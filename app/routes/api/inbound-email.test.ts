import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { RouterContextProvider } from "react-router";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import fixture from "./__fixtures__/resend-email-received.json";

/**
 * The webhook's front door: who may knock, who is home, and what happens when
 * the same knock comes twice. The background processing is stubbed — its own
 * tests cover what an email becomes — so these check only what the route
 * decides before it answers. Requests are signed here exactly as Svix signs
 * them, and verified by the real Resend SDK.
 */

const { waitUntil, processInboundEmail } = vi.hoisted(() => ({
	waitUntil: vi.fn(),
	processInboundEmail: vi.fn(async () => undefined),
}));

vi.mock("@vercel/functions", () => ({ waitUntil }));
vi.mock("~/lib/inbound-email.server", async (importOriginal) => ({
	...(await importOriginal<typeof import("~/lib/inbound-email.server")>()),
	processInboundEmail,
}));

const directory = mkdtempSync(join(tmpdir(), "inbound-email-route-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type RouteModule = typeof import("./inbound-email");
type DbModule = typeof import("../../../db");

let route: RouteModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const SECRET_BYTES = randomBytes(24);
const SECRET = `whsec_${SECRET_BYTES.toString("base64")}`;

const CONFIGURED_ENV = {
	RESEND_API_KEY: "re_test_key",
	RESEND_WEBHOOK_SECRET: SECRET,
	INBOUND_EMAIL_DOMAIN: "in.example.test",
};

/** Svix's scheme: `v1,` + base64 HMAC-SHA256 of `id.timestamp.body`. */
function sign(body: string, secret: Buffer = SECRET_BYTES) {
	const id = `msg_${randomBytes(8).toString("hex")}`;
	const timestamp = `${Math.floor(Date.now() / 1000)}`;
	const signature = createHmac("sha256", secret)
		.update(`${id}.${timestamp}.${body}`)
		.digest("base64");
	return {
		"svix-id": id,
		"svix-timestamp": timestamp,
		"svix-signature": `v1,${signature}`,
	};
}

function post(
	event: unknown,
	headers: Record<string, string> = sign(JSON.stringify(event)),
) {
	const request = new Request("http://localhost/api/inbound-email", {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify(event),
	});
	const args: Parameters<RouteModule["action"]>[0] = {
		request,
		url: new URL(request.url),
		params: {},
		pattern: "/api/inbound-email",
		context: new RouterContextProvider(),
	};
	return route.action(args);
}

function withRecipient(address: string) {
	return {
		...fixture,
		data: { ...fixture.data, to: [address], received_for: [address] },
	};
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	route = await import("./inbound-email");
	({ db, schema } = await import("../../../db"));

	await db
		.insert(schema.user)
		.values({ id: USER_ID, email: "one@example.com" });
	await db
		.insert(schema.inboundAddresses)
		.values({ userId: USER_ID, token: "abcdefghijklmnop" });
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	vi.clearAllMocks();
	for (const [key, value] of Object.entries(CONFIGURED_ENV)) {
		vi.stubEnv(key, value);
	}
	await db.delete(schema.inboundEmails);
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("POST /api/inbound-email", () => {
	it("is not there at all when email intake is not configured", async () => {
		vi.stubEnv("RESEND_WEBHOOK_SECRET", "");

		const response = await post(fixture);

		expect(response.status).toBe(404);
	});

	it("refuses a payload signed with another secret", async () => {
		const response = await post(
			fixture,
			sign(JSON.stringify(fixture), randomBytes(24)),
		);

		expect(response.status).toBe(401);
		await expect(db.select().from(schema.inboundEmails)).resolves.toEqual([]);
	});

	it("refuses a payload altered after it was signed", async () => {
		const headers = sign(JSON.stringify(fixture));
		const tampered = withRecipient("receipts+abcdefghijklmnop@in.example.test");
		tampered.data.subject = "Something else";

		const response = await post(tampered, headers);

		expect(response.status).toBe(401);
	});

	it("records the email and processes it after answering", async () => {
		const response = await post(fixture);

		expect(response.status).toBe(200);
		const rows = await db.select().from(schema.inboundEmails);
		expect(rows).toEqual([
			expect.objectContaining({
				userId: USER_ID,
				providerEmailId: fixture.data.email_id,
				from: "Example Shop <receipts@shop.example>",
				subject: "Your receipt from Example Shop",
				receivedAt: new Date("2026-09-17T10:00:00.000Z"),
				status: "processing",
			}),
		]);
		expect(waitUntil).toHaveBeenCalledTimes(1);
		expect(processInboundEmail).toHaveBeenCalledWith(
			expect.objectContaining({
				inboundEmailId: rows[0].id,
				userId: USER_ID,
				providerEmailId: fixture.data.email_id,
				startNextRun: expect.any(Function),
			}),
		);
	});

	it("answers an unknown address like any other, and records nothing", async () => {
		const response = await post(
			withRecipient("receipts+zzzzzzzzzzzzzzzz@in.example.test"),
		);

		expect(response.status).toBe(200);
		await expect(db.select().from(schema.inboundEmails)).resolves.toEqual([]);
		expect(processInboundEmail).not.toHaveBeenCalled();
	});

	it("processes a redelivered email only once", async () => {
		await post(fixture);
		const retry = await post(fixture);

		expect(retry.status).toBe(200);
		await expect(db.select().from(schema.inboundEmails)).resolves.toHaveLength(
			1,
		);
		expect(processInboundEmail).toHaveBeenCalledTimes(1);
	});

	it("acknowledges an event it does not handle without acting on it", async () => {
		const response = await post({ ...fixture, type: "email.delivered" });

		expect(response.status).toBe(200);
		await expect(db.select().from(schema.inboundEmails)).resolves.toEqual([]);
	});
});
