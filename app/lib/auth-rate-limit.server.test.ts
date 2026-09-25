import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Against a real (temporary, local) libSQL database, like the daily quota's
 * tests: the window logic lives in one upsert, and a double would pass
 * whatever that SQL said.
 */

const directory = mkdtempSync(join(tmpdir(), "auth-rate-limit-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope. dotenv does not overwrite variables that are already set.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type LimiterModule = typeof import("~/lib/auth-rate-limit.server");
type DbModule = typeof import("../../db");

let limiter: LimiterModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const T0 = new Date("2026-09-25T12:00:00.000Z");
const minutesAfter = (minutes: number) =>
	new Date(T0.getTime() + minutes * 60_000);

/** A request as Vercel delivers it: the client IP in `x-real-ip`. */
function requestFrom(ip: string): Request {
	return new Request("https://example.com/login", {
		method: "POST",
		headers: { "x-real-ip": ip },
	});
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	limiter = await import("~/lib/auth-rate-limit.server");
	({ db, schema } = await import("../../db"));
});

beforeEach(async () => {
	await db.delete(schema.authRateLimit);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

async function attempts(
	count: number,
	{
		ip = "203.0.113.1",
		email = "one@example.com",
		kind = "sign_in",
		now = T0,
	}: {
		ip?: string;
		email?: string;
		kind?: Parameters<LimiterModule["consumeAuthAttempt"]>[1];
		now?: Date;
	} = {},
) {
	const results = [];
	for (let i = 0; i < count; i++) {
		results.push(
			await limiter.consumeAuthAttempt(requestFrom(ip), kind, email, { now }),
		);
	}
	return results;
}

describe("consumeAuthAttempt", () => {
	it("allows up to the per-email cap, then refuses until the window ends", async () => {
		const { perEmail } = limiter.AUTH_RATE_LIMITS;
		const results = await attempts(perEmail + 1);

		expect(results.slice(0, perEmail).every((r) => r.allowed)).toBe(true);
		expect(results[perEmail]).toEqual({
			allowed: false,
			retryAt: minutesAfter(15),
		});
	});

	it("counts one email across IPs, and folds its case and whitespace", async () => {
		const { perEmail } = limiter.AUTH_RATE_LIMITS;
		for (let i = 0; i < perEmail; i++) {
			await attempts(1, { ip: `198.51.100.${i}`, email: "One@Example.com " });
		}

		const [next] = await attempts(1, {
			ip: "198.51.100.99",
			email: "one@example.com",
		});
		expect(next.allowed).toBe(false);
	});

	it("refuses one IP past the per-IP cap, whatever emails it names", async () => {
		const { perIp } = limiter.AUTH_RATE_LIMITS;
		for (let i = 0; i < perIp; i++) {
			const [result] = await attempts(1, { email: `user${i}@example.com` });
			expect(result.allowed).toBe(true);
		}

		const [next] = await attempts(1, { email: "fresh@example.com" });
		expect(next.allowed).toBe(false);
	});

	it("does not spend an email's allowance on attempts its IP already refused", async () => {
		const { perIp } = limiter.AUTH_RATE_LIMITS;
		for (let i = 0; i < perIp; i++) {
			await attempts(1, { email: `user${i}@example.com` });
		}
		// Refused at the IP bucket, so the victim's email bucket stays untouched.
		await attempts(10, { email: "victim@example.com" });

		const [fromElsewhere] = await attempts(1, {
			ip: "192.0.2.7",
			email: "victim@example.com",
		});
		expect(fromElsewhere.allowed).toBe(true);
	});

	it("starts a fresh window once the old one has passed", async () => {
		const { perEmail } = limiter.AUTH_RATE_LIMITS;
		await attempts(perEmail);

		const [stillBlocked] = await attempts(1, { now: minutesAfter(14) });
		expect(stillBlocked.allowed).toBe(false);

		const [afterWindow] = await attempts(1, { now: minutesAfter(15) });
		expect(afterWindow.allowed).toBe(true);

		// The new window has room for the full cap again.
		const rest = await attempts(perEmail - 1, { now: minutesAfter(16) });
		expect(rest.every((r) => r.allowed)).toBe(true);
	});

	it("keeps separate buckets per kind", async () => {
		const { perEmail } = limiter.AUTH_RATE_LIMITS;
		await attempts(perEmail + 1, { kind: "sign_in" });

		const [reset] = await attempts(1, { kind: "password_reset" });
		expect(reset.allowed).toBe(true);
	});

	it("lets every concurrent attempt through only while the cap has room", async () => {
		const { perEmail } = limiter.AUTH_RATE_LIMITS;
		const results = await Promise.all(
			Array.from({ length: perEmail * 2 }, () =>
				limiter.consumeAuthAttempt(
					requestFrom("203.0.113.1"),
					"sign_in",
					"one@example.com",
					{ now: T0 },
				),
			),
		);

		expect(results.filter((r) => r.allowed)).toHaveLength(perEmail);
	});

	it("stores neither the IP nor the email in the clear", async () => {
		await attempts(1, { ip: "203.0.113.1", email: "one@example.com" });

		const rows = await db.select().from(schema.authRateLimit);
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row.key).toMatch(/^[0-9a-f]{64}$/);
		}
	});

	it("sweeps windows that have passed", async () => {
		await attempts(1, { email: "old@example.com" });
		await attempts(1, { ip: "192.0.2.7", now: minutesAfter(20) });

		const rows = await db.select().from(schema.authRateLimit);
		// Only the second attempt's IP + email rows remain.
		expect(rows).toHaveLength(2);
		expect(
			rows.every((r) => r.windowStart === minutesAfter(20).getTime()),
		).toBe(true);
	});
});

describe("authRateLimitMessage", () => {
	it("says roughly when to try again", () => {
		expect(
			limiter.authRateLimitMessage(
				{ allowed: false, retryAt: minutesAfter(12) },
				minutesAfter(0.5),
			),
		).toBe("Too many attempts. Please try again in about 12 minutes.");
		expect(
			limiter.authRateLimitMessage(
				{ allowed: false, retryAt: minutesAfter(1) },
				minutesAfter(0.2),
			),
		).toBe("Too many attempts. Please try again in a minute.");
	});
});

describe("authRateLimitedResponse", () => {
	it("is the form's error shape as a 429", () => {
		const response = limiter.authRateLimitedResponse(
			{ allowed: false, retryAt: minutesAfter(2) },
			T0,
		);
		expect(response.init?.status).toBe(429);
		expect(response.data).toEqual({
			error: "Too many attempts. Please try again in about 2 minutes.",
		});
	});
});
