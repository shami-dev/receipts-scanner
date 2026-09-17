import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Lazy creation and rotation of a user's private receipts address. A real
 * temporary libSQL file, since "lazy" and "rotate" are both about what a
 * second call sees after a first one wrote a row.
 */

const directory = mkdtempSync(join(tmpdir(), "inbound-address-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type AddressModule = typeof import("~/lib/inbound-address.server");
type DbModule = typeof import("../../db");

let address: AddressModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_A = "user-a";
const USER_B = "user-b";

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	address = await import("~/lib/inbound-address.server");
	({ db, schema } = await import("../../db"));

	await db.insert(schema.user).values([
		{ id: USER_A, email: "a@example.com" },
		{ id: USER_B, email: "b@example.com" },
	]);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

describe("generateInboundToken", () => {
	it("matches the pattern the webhook parses addresses with", () => {
		for (let i = 0; i < 20; i++) {
			expect(address.generateInboundToken()).toMatch(/^[a-z2-7]{16}$/);
		}
	});
});

describe("inboundAddressString", () => {
	it("builds the receipts+<token>@<domain> form", () => {
		expect(address.inboundAddressString("abcd", "in.example.test")).toBe(
			"receipts+abcd@in.example.test",
		);
	});
});

describe("getOrCreateInboundAddress", () => {
	it("creates a row on first call", async () => {
		const token = await address.getOrCreateInboundAddress(USER_A);
		expect(token).toMatch(/^[a-z2-7]{16}$/);

		const row = await db.query.inboundAddresses.findFirst({
			where: (table, { eq }) => eq(table.userId, USER_A),
		});
		expect(row?.token).toBe(token);
	});

	it("returns the same token on a second call", async () => {
		const first = await address.getOrCreateInboundAddress(USER_B);
		const second = await address.getOrCreateInboundAddress(USER_B);
		expect(second).toBe(first);
	});
});

describe("rotateInboundAddress", () => {
	it("replaces an existing token", async () => {
		const original = await address.getOrCreateInboundAddress(USER_A);
		const rotated = await address.rotateInboundAddress(USER_A);

		expect(rotated).not.toBe(original);

		const row = await db.query.inboundAddresses.findFirst({
			where: (table, { eq }) => eq(table.userId, USER_A),
		});
		expect(row?.token).toBe(rotated);
	});

	it("creates a row for a user with none yet", async () => {
		const userId = "user-c";
		await db.insert(schema.user).values({ id: userId, email: "c@example.com" });

		const token = await address.rotateInboundAddress(userId);
		expect(token).toMatch(/^[a-z2-7]{16}$/);
	});
});
