import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Run against a real (temporary, local) libSQL database rather than a fake.
 * The whole point of the counter is that it is atomic in the database and
 * survives outside the process — a double would pass whatever the SQL said.
 */

const directory = mkdtempSync(join(tmpdir(), "daily-usage-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope. dotenv does not overwrite variables that are already set, so
// this wins over a developer's .env.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type RateLimitModule = typeof import("~/lib/rate-limit.server");
type DbModule = typeof import("../../db");

let rateLimit: RateLimitModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

const MONDAY = new Date("2026-08-17T09:30:00.000Z");
const MONDAY_LATE = new Date("2026-08-17T23:10:00.000Z");
const TUESDAY = new Date("2026-08-18T00:05:00.000Z");

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	rateLimit = await import("~/lib/rate-limit.server");
	({ db, schema } = await import("../../db"));

	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

beforeEach(async () => {
	await db.delete(schema.dailyUsage);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

describe("utcDay / nextUtcMidnight", () => {
	it("names the UTC day, not the server's", () => {
		expect(rateLimit.utcDay(new Date("2026-08-17T23:59:59.000Z"))).toBe(
			"2026-08-17",
		);
		expect(rateLimit.utcDay(new Date("2026-08-18T00:00:00.000Z"))).toBe(
			"2026-08-18",
		);
	});

	it("resets at the next UTC midnight", () => {
		expect(rateLimit.nextUtcMidnight(MONDAY).toISOString()).toBe(
			"2026-08-18T00:00:00.000Z",
		);
		expect(
			rateLimit
				.nextUtcMidnight(new Date("2026-08-17T00:00:00.000Z"))
				.toISOString(),
		).toBe("2026-08-18T00:00:00.000Z");
	});
});

describe("consumeDailyQuota", () => {
	it("allows exactly the limit, then refuses", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;

		for (let used = 1; used <= limit; used++) {
			const result = await rateLimit.consumeDailyQuota(
				USER_ID,
				"receipt_upload",
				{ now: MONDAY },
			);
			expect(result).toEqual({ allowed: true, remaining: limit - used });
		}

		const blocked = await rateLimit.consumeDailyQuota(
			USER_ID,
			"receipt_upload",
			{ now: MONDAY },
		);
		expect(blocked).toEqual({
			allowed: false,
			limit,
			resetAt: new Date("2026-08-18T00:00:00.000Z"),
		});
	});

	it("does not keep counting once the cap is reached", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		for (let i = 0; i < limit + 5; i++) {
			await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
			});
		}

		const rows = await db.select().from(schema.dailyUsage);
		expect(rows).toHaveLength(1);
		expect(rows[0].count).toBe(limit);
	});

	it("counts each user separately", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		for (let i = 0; i < limit; i++) {
			await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
			});
		}

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", { now: MONDAY }),
		).resolves.toMatchObject({ allowed: false });
		await expect(
			rateLimit.consumeDailyQuota(OTHER_USER_ID, "receipt_upload", {
				now: MONDAY,
			}),
		).resolves.toMatchObject({ allowed: true, remaining: limit - 1 });
	});

	it("counts each kind against its own limit", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		for (let i = 0; i < limit; i++) {
			await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
			});
		}

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "duplicate_check", { now: MONDAY }),
		).resolves.toMatchObject({
			allowed: true,
			remaining: rateLimit.DAILY_LIMITS.duplicate_check - 1,
		});
	});

	it("starts over on the next UTC day and sweeps the old row", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		for (let i = 0; i < limit; i++) {
			await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY_LATE,
			});
		}
		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY_LATE,
			}),
		).resolves.toMatchObject({ allowed: false });

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", { now: TUESDAY }),
		).resolves.toMatchObject({ allowed: true, remaining: limit - 1 });

		const rows = await db.select().from(schema.dailyUsage);
		expect(rows.map((row) => row.day)).toEqual(["2026-08-18"]);
	});

	it("does not sweep another user's rows", async () => {
		await rateLimit.consumeDailyQuota(OTHER_USER_ID, "receipt_upload", {
			now: MONDAY,
		});
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			now: TUESDAY,
		});

		const rows = await db.select().from(schema.dailyUsage);
		expect(rows).toHaveLength(2);
	});

	it("holds the cap when requests overlap", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		const results = await Promise.all(
			Array.from({ length: limit + 10 }, () =>
				rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", { now: MONDAY }),
			),
		);

		expect(results.filter((r) => r.allowed)).toHaveLength(limit);
	});
});

/**
 * A batch upload extracts N receipts in one action. Charging 1 would be an N x
 * hole in the cap; charging them one at a time would let a batch of five run
 * out after four, with the money already spent and nothing able to refund it.
 */
describe("claiming several slots at once", () => {
	it("counts every slot in the batch", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				count: 5,
				now: MONDAY,
			}),
		).resolves.toEqual({ allowed: true, remaining: limit - 5 });

		const rows = await db.select().from(schema.dailyUsage);
		expect(rows).toHaveLength(1);
		expect(rows[0].count).toBe(5);
	});

	it("refuses the whole batch when it does not fit, and charges nothing", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		// Two slots short of what the batch needs.
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			count: limit - 3,
			now: MONDAY,
		});

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				count: 5,
				now: MONDAY,
			}),
		).resolves.toEqual({
			allowed: false,
			limit,
			resetAt: new Date("2026-08-18T00:00:00.000Z"),
		});

		// The refusal left the counter exactly where it was: a rejected batch
		// must not quietly spend part of the day's allowance.
		const rows = await db.select().from(schema.dailyUsage);
		expect(rows[0].count).toBe(limit - 3);
	});

	it("allows a batch that exactly fills the remaining room", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			count: limit - 5,
			now: MONDAY,
		});

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				count: 5,
				now: MONDAY,
			}),
		).resolves.toEqual({ allowed: true, remaining: 0 });
	});

	// The insert path has no `setWhere` to stop it, so this one has to be
	// refused before the statement runs or it would write straight past the cap.
	it("refuses a batch larger than the whole day's limit, even on an empty counter", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
				count: limit + 1,
				now: MONDAY,
			}),
		).resolves.toMatchObject({ allowed: false, limit });

		const rows = await db.select().from(schema.dailyUsage);
		expect(rows).toHaveLength(0);
	});

	it("holds the cap when whole batches overlap", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		const batches = Math.floor(limit / 5) + 4;

		const results = await Promise.all(
			Array.from({ length: batches }, () =>
				rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
					count: 5,
					now: MONDAY,
				}),
			),
		);

		expect(results.filter((r) => r.allowed)).toHaveLength(
			Math.floor(limit / 5),
		);
		const rows = await db.select().from(schema.dailyUsage);
		expect(rows[0].count).toBe(Math.floor(limit / 5) * 5);
	});

	it("still defaults to one slot for callers that pass no count", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;

		await expect(
			rateLimit.consumeDailyQuota(USER_ID, "receipt_upload"),
		).resolves.toEqual({ allowed: true, remaining: limit - 1 });
	});
});

describe("peekDailyQuota", () => {
	it("reports zero used on an untouched counter", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", { now: MONDAY }),
		).resolves.toEqual({
			used: 0,
			remaining: limit,
			limit,
			resetAt: new Date("2026-08-18T00:00:00.000Z"),
		});
	});

	it("reflects what was spent without spending any itself", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			count: 3,
			now: MONDAY,
		});

		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", { now: MONDAY }),
		).resolves.toMatchObject({ used: 3, remaining: limit - 3 });

		// The peek is a read: the counter is still at 3.
		const rows = await db.select().from(schema.dailyUsage);
		expect(rows[0].count).toBe(3);
	});

	it("ignores a row left over from an earlier day", async () => {
		const limit = rateLimit.DAILY_LIMITS.receipt_upload;
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			count: limit,
			now: MONDAY_LATE,
		});

		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", { now: TUESDAY }),
		).resolves.toMatchObject({ used: 0, remaining: limit });
	});

	it("shares one query across calls carrying the same request, so a layout and its page don't each pay for it", async () => {
		await rateLimit.consumeDailyQuota(USER_ID, "receipt_upload", {
			count: 3,
			now: MONDAY,
		});
		const request = new Request("https://example.test/upload");

		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
				request,
			}),
		).resolves.toMatchObject({ used: 3 });

		// A write behind the cache's back — standing in for what a second,
		// uncached query on the same request would have seen.
		await db
			.update(schema.dailyUsage)
			.set({ count: 10 })
			.where(eq(schema.dailyUsage.userId, USER_ID));

		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
				request,
			}),
		).resolves.toMatchObject({ used: 3 });

		// A different request is a different navigation: it gets its own,
		// fresh read rather than inheriting the first request's cache.
		await expect(
			rateLimit.peekDailyQuota(USER_ID, "receipt_upload", {
				now: MONDAY,
				request: new Request("https://example.test/upload"),
			}),
		).resolves.toMatchObject({ used: 10 });
	});
});

describe("dailyLimitMessage", () => {
	it("names the limit and when it lifts", () => {
		const message = rateLimit.dailyLimitMessage(
			{
				allowed: false,
				limit: 20,
				resetAt: new Date("2026-08-18T00:00:00.000Z"),
			},
			"receipt_upload",
			MONDAY,
		);
		expect(message).toBe(
			"You have reached today's limit of 20 receipts. Please try again in about 15 hours.",
		);
	});

	it("reads sensibly in the last hour of the day", () => {
		const message = rateLimit.dailyLimitMessage(
			{
				allowed: false,
				limit: 60,
				resetAt: new Date("2026-08-18T00:00:00.000Z"),
			},
			"duplicate_check",
			MONDAY_LATE,
		);
		expect(message).toBe(
			"You have reached today's limit of 60 receipt checks. Please try again in under an hour.",
		);
	});
});
