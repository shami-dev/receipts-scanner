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

/**
 * The next run's front door: only a handoff key the email still holds gets
 * in, and only once. The run itself is stubbed — the chaining tests in
 * `inbound-email.server.test.ts` cover what it does.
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

const directory = mkdtempSync(join(tmpdir(), "inbound-email-continue-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type RouteModule = typeof import("./inbound-email-continue");
type DbModule = typeof import("../../../db");

let route: RouteModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const KEY = "the-handoff-key";

const CONFIGURED_ENV = {
	RESEND_API_KEY: "re_test_key",
	RESEND_WEBHOOK_SECRET: "whsec_test",
	INBOUND_EMAIL_DOMAIN: "in.example.test",
};

const PREVIOUS = [
	{ index: 0, filename: "0.pdf", ok: true, token: "pending-0" },
	{
		index: 1,
		filename: "1.pdf",
		ok: false,
		reason: "over-limit",
		message: "Only 5 attachments in an email are scanned at a time.",
	},
];

function post(body: string) {
	const request = new Request(
		"https://receipts.example/api/inbound-email/continue",
		{ method: "POST", headers: { "content-type": "application/json" }, body },
	);
	const args: Parameters<RouteModule["action"]>[0] = {
		request,
		url: new URL(request.url),
		params: {},
		pattern: "/api/inbound-email/continue",
		context: new RouterContextProvider(),
	};
	return route.action(args);
}

const handoff = (overrides: Record<string, unknown> = {}) =>
	JSON.stringify({
		inboundEmailId: "email-1",
		userId: USER_ID,
		key: KEY,
		...overrides,
	});

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	route = await import("./inbound-email-continue");
	({ db, schema } = await import("../../../db"));

	await db
		.insert(schema.user)
		.values({ id: USER_ID, email: "one@example.com" });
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
	await db.insert(schema.inboundEmails).values({
		id: "email-1",
		userId: USER_ID,
		providerEmailId: "provider-1",
		from: "Shop <shop@example.com>",
		subject: "Your receipts",
		status: "processing",
		results: { attachments: PREVIOUS, continuation: KEY, run: 3 },
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("POST /api/inbound-email/continue", () => {
	it("is not there at all when email intake is not configured", async () => {
		vi.stubEnv("RESEND_WEBHOOK_SECRET", "");

		const response = await post(handoff());

		expect(response.status).toBe(404);
	});

	it.each([
		["a body that isn't JSON", "{"],
		["a handoff with a field missing", JSON.stringify({ key: KEY })],
		["a handoff with a key that isn't text", handoff({ key: 42 })],
	])("refuses %s", async (_, body) => {
		const response = await post(body);

		expect(response.status).toBe(400);
		expect(processInboundEmail).not.toHaveBeenCalled();
	});

	it("claims the email and runs it chained, from what was recorded", async () => {
		const response = await post(handoff());

		expect(response.status).toBe(202);
		expect(waitUntil).toHaveBeenCalledTimes(1);
		expect(processInboundEmail).toHaveBeenCalledWith(
			expect.objectContaining({
				inboundEmailId: "email-1",
				userId: USER_ID,
				providerEmailId: "provider-1",
				from: "Shop <shop@example.com>",
				subject: "Your receipts",
				previous: PREVIOUS,
				chained: true,
				run: 3,
				startNextRun: expect.any(Function),
			}),
		);
		const [row] = await db.select().from(schema.inboundEmails);
		expect(row.results).toEqual({ attachments: PREVIOUS, run: 3 });
	});

	it("runs a repeated trigger only once", async () => {
		await post(handoff());
		const repeat = await post(handoff());

		expect(repeat.status).toBe(409);
		expect(processInboundEmail).toHaveBeenCalledTimes(1);
	});

	it("claims nothing once the email has finished without it", async () => {
		// The last run couldn't start this one, and wrote the email partial.
		await db.update(schema.inboundEmails).set({ status: "partial" });

		const response = await post(handoff());

		expect(response.status).toBe(409);
		expect(processInboundEmail).not.toHaveBeenCalled();
	});

	it.each([
		["another key", { key: "a-guess" }],
		["another user", { userId: "someone-else" }],
	])("claims nothing with %s", async (_, override) => {
		const response = await post(handoff(override));

		expect(response.status).toBe(409);
		expect(processInboundEmail).not.toHaveBeenCalled();
	});
});
