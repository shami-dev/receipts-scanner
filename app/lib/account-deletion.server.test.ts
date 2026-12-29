import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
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
 * What is left after an account is deleted, checked against a real (temporary,
 * local) database. Rows are made from the live schema rather than listed here,
 * so a table added later is covered the day it appears: every table that isn't
 * shared gets a row per user, and forgetting to delete it fails these tests.
 */

const { deleteUserFiles, listUserFiles } = vi.hoisted(() => ({
	deleteUserFiles: vi.fn(async (_userId: string) => 0),
	listUserFiles: vi.fn(async (_userId: string): Promise<string[]> => []),
}));
vi.mock("~/lib/cloudinary.server", () => ({ deleteUserFiles, listUserFiles }));

const directory = mkdtempSync(join(tmpdir(), "account-deletion-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

const LEAVING = "user-1";
/** Starts with the other's id, so a prefix match would catch it. */
const STAYING = "user-10";

/** Tables with rows nobody owns, parents first. */
const SHARED = [
	"stores",
	"categories",
	"subcategories",
	"product_types",
	"products",
];
/** Hashed attempt counts that name nobody, and Drizzle's own bookkeeping. */
const NOT_ABOUT_A_USER = ["auth_rate_limit", "__drizzle_migrations"];

let client: Client;
let db: typeof import("../../db").db;
let deletion: typeof import("./account-deletion.server");

async function tableNames(): Promise<string[]> {
	const { rows } = await client.execute(
		"select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
	);
	return rows.map(({ name }) => String(name));
}

async function ownedTables(): Promise<string[]> {
	const names = await tableNames();
	const owned = names.filter(
		(name) =>
			name !== "user" &&
			name !== "receipts" &&
			!SHARED.includes(name) &&
			!NOT_ABOUT_A_USER.includes(name),
	);
	// Parents first.
	return ["user", "receipts", ...owned];
}

/** One row with every required column filled, and every reference pointed at `owner`'s rows. */
async function insertRow(
	table: string,
	owner: string,
	overrides: Record<string, string | null> = {},
): Promise<void> {
	const { rows: columns } = await client.execute(
		`pragma table_info("${table}")`,
	);
	const { rows: references } = await client.execute(
		`pragma foreign_key_list("${table}")`,
	);
	const values: Record<string, string | number | null> = {};
	for (const { name, type, notnull, dflt_value, pk } of columns) {
		if (dflt_value !== null || (!notnull && !pk)) continue;
		values[String(name)] =
			String(type).toLowerCase() === "text" ? `${table}-${owner}` : 1;
	}
	for (const { from, table: target } of references) {
		const parent = String(target);
		if (parent === "user") values[String(from)] = owner;
		else if (SHARED.includes(parent)) values[String(from)] = `${parent}-shared`;
		else values[String(from)] = `${parent}-${owner}`;
	}
	if (table === "user") values.id = owner;
	if (table === "verification") values.value = owner;
	Object.assign(values, overrides);

	const names = Object.keys(values);
	await client.execute({
		sql: `insert into "${table}" (${names.map((name) => `"${name}"`).join()}) values (${names.map(() => "?").join()})`,
		args: Object.values(values),
	});
}

async function seedUser(userId: string): Promise<void> {
	for (const table of await ownedTables()) await insertRow(table, userId);
	// A product the account added to the list, bought and learned.
	await insertRow("product_types", userId, { name_key: "black-garlic" });
	await insertRow("products", userId, {
		product_type_id: `product_types-${userId}`,
	});
	const own = `${userId}-added`;
	const ofIt = { product_id: `products-${userId}` };
	await insertRow("receipt_items", own, {
		...ofIt,
		receipt_id: `receipts-${userId}`,
	});
	await insertRow("product_aliases", own, { ...ofIt, user_id: userId });
}

/** Every row of every table. */
async function snapshot(): Promise<Record<string, unknown>> {
	const contents: Record<string, unknown> = {};
	for (const name of await tableNames()) {
		const { rows } = await client.execute(`select * from "${name}"`);
		contents[name] = rows.map((row) => ({ ...row }));
	}
	return contents;
}

beforeAll(async () => {
	client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	({ db } = await import("../../db"));
	deletion = await import("./account-deletion.server");
});

beforeEach(async () => {
	const deletes = (await tableNames())
		.filter((name) => name !== "__drizzle_migrations")
		.map((name) => `delete from "${name}";`);
	await client.executeMultiple(
		`pragma foreign_keys = off; ${deletes.join(" ")} pragma foreign_keys = on;`,
	);
	for (const table of SHARED) {
		await insertRow(
			table,
			"shared",
			table === "product_types" ? { user_id: null } : undefined,
		);
	}
	// A name everyone shares, owned by nobody.
	await insertRow("product_aliases", "shared", { user_id: null });
	await seedUser(STAYING);

	deleteUserFiles.mockReset().mockResolvedValue(0);
	listUserFiles.mockReset().mockResolvedValue([]);
});

afterEach(async () => {
	vi.restoreAllMocks();
	await db.run(sql`pragma foreign_keys = on`);
});

afterAll(() => {
	client.close();
	rmSync(directory, { recursive: true, force: true });
});

describe("deleteAccount", () => {
	it.each([
		["on", sql`pragma foreign_keys = on`],
		// A cascade can't cover for a table missing from the list.
		["off", sql`pragma foreign_keys = off`],
	])("leaves the database as if the account never existed, with foreign keys %s", async (_, pragma) => {
		const before = await snapshot();
		await seedUser(LEAVING);
		expect(await snapshot()).not.toEqual(before);

		await db.run(pragma);
		await expect(deletion.deleteAccount(LEAVING)).resolves.toEqual({
			filesLeft: false,
		});

		expect(await snapshot()).toEqual(before);
	});

	it("deletes files while the account exists, then again once it is gone", async () => {
		await seedUser(LEAVING);
		const existed: boolean[] = [];
		deleteUserFiles.mockImplementation(async (userId) => {
			const { rows } = await client.execute({
				sql: "select id from user where id = ?",
				args: [userId],
			});
			existed.push(rows.length > 0);
			return 0;
		});

		await deletion.deleteAccount(LEAVING);

		expect(existed).toEqual([true, false]);
	});

	it("keeps every row when the files can't be deleted", async () => {
		await seedUser(LEAVING);
		const before = await snapshot();
		deleteUserFiles.mockRejectedValueOnce(new Error("storage is down"));

		await expect(deletion.deleteAccount(LEAVING)).rejects.toThrow(
			"storage is down",
		);

		expect(await snapshot()).toEqual(before);
	});

	it("says when the last look for files failed, without logging a secret", async () => {
		await seedUser(LEAVING);
		const logged = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		deleteUserFiles.mockResolvedValueOnce(2).mockRejectedValueOnce({
			error: { http_code: 420, message: "Rate limited" },
			request_options: { auth: "key:secret" },
		});

		await expect(deletion.deleteAccount(LEAVING)).resolves.toEqual({
			filesLeft: true,
		});

		expect(deleteUserFiles.mock.calls).toEqual([[LEAVING], [LEAVING]]);
		const line = logged.mock.calls[0]?.join(" ");
		expect(line).toContain(LEAVING);
		expect(line).not.toContain("secret");
	});

	it("refuses the demo account before touching anything", async () => {
		await seedUser("demo");
		const before = await snapshot();

		await expect(deletion.deleteAccount("demo")).rejects.toThrow("demo");

		expect(deleteUserFiles).not.toHaveBeenCalled();
		expect(await snapshot()).toEqual(before);
	});
});

describe("summarizeAccount", () => {
	const REVIEW_FILE = `pending_receipts-${LEAVING}`;

	it("counts only this account's rows and files", async () => {
		await seedUser(LEAVING);
		listUserFiles.mockResolvedValue([REVIEW_FILE, `${REVIEW_FILE}_preview`]);
		await expect(deletion.summarizeAccount(LEAVING)).resolves.toEqual({
			email: `user-${LEAVING}`,
			receipts: 1,
			toReview: 1,
			emails: 1,
			storedFiles: 2,
			filesMissing: false,
		});
	});

	it("still answers for an account that is already gone", async () => {
		listUserFiles.mockResolvedValue(["left-behind"]);
		await expect(deletion.summarizeAccount("gone")).resolves.toMatchObject({
			email: null,
			receipts: 0,
			storedFiles: 1,
			filesMissing: false,
		});
	});

	it("notices storage that holds none of the recorded files, even if it isn't empty", async () => {
		await seedUser(LEAVING);
		listUserFiles.mockResolvedValue(["some-other-file"]);
		await expect(deletion.summarizeAccount(LEAVING)).resolves.toMatchObject({
			filesMissing: true,
		});
	});

	it("notices empty storage for receipts from before files were recorded", async () => {
		await seedUser(LEAVING);
		await client.execute({
			sql: "delete from pending_receipts where user_id = ?",
			args: [LEAVING],
		});
		await expect(deletion.summarizeAccount(LEAVING)).resolves.toMatchObject({
			filesMissing: true,
		});
	});

	it("finds an older photo recorded with its extension", async () => {
		await seedUser(LEAVING);
		await client.execute({
			sql: "update pending_receipts set cloudinary_public_id = 'photo.jpg' where user_id = ?",
			args: [LEAVING],
		});
		listUserFiles.mockResolvedValue(["photo"]);
		await expect(deletion.summarizeAccount(LEAVING)).resolves.toMatchObject({
			filesMissing: false,
		});
	});
});
