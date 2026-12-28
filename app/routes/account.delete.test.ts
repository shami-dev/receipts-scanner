import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { redirect } from "react-router";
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
 * Who may delete an account, with the real sign-in library and a (temporary,
 * local) database. What gets deleted is `account-deletion.server.test.ts`'s.
 */

const directory = mkdtempSync(join(tmpdir(), "account-delete-route-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";
process.env.BETTER_AUTH_URL = "http://localhost";

const mocks = vi.hoisted(() => ({
	deleteUserFiles: vi.fn(async (_userId: string) => 0),
	dropAllKeptDrafts: vi.fn(),
	forgetAllUploadFiles: vi.fn(async () => undefined),
}));
vi.mock("~/lib/cloudinary.server", () => ({
	deleteUserFiles: mocks.deleteUserFiles,
	listUserFiles: vi.fn(),
}));
vi.mock("~/lib/kept-draft", () => ({
	dropAllKeptDrafts: mocks.dropAllKeptDrafts,
}));
vi.mock("~/lib/saved-upload-files", () => ({
	forgetAllUploadFiles: mocks.forgetAllUploadFiles,
}));

const PASSWORD = "correct horse";

let route: typeof import("./account.delete");
let auth: typeof import("~/lib/auth.server").auth;
let demo: typeof import("~/lib/demo.server");
let database: typeof import("../../db");
let session: string;

/** The `name=value` a browser would send back for each `Set-Cookie`. */
function asCookies(headers: Headers): string {
	return headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
}

async function submit(password: string, cookie = session): Promise<unknown> {
	const request = new Request("http://localhost/account/delete", {
		method: "POST",
		headers: { Cookie: cookie },
		body: new URLSearchParams({ password }),
	});
	type Args = Parameters<typeof route.action>[0];
	try {
		// Only `request` is read.
		return await route.action({ request } as Partial<Args> as Args);
	} catch (thrown) {
		return thrown;
	}
}

async function emails(): Promise<string[]> {
	const users = await database.db.query.user.findMany();
	return users.map(({ email }) => email).sort();
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	database = await import("../../db");
	({ auth } = await import("~/lib/auth.server"));
	demo = await import("~/lib/demo.server");
	route = await import("./account.delete");
});

beforeEach(async () => {
	const { db, schema } = database;
	await db.delete(schema.authRateLimit);
	await db.delete(schema.user);
	for (const name of ["ada", "bob"]) {
		const { headers } = await auth.api.signUpEmail({
			body: { name, email: `${name}@example.test`, password: PASSWORD },
			returnHeaders: true,
		});
		if (name === "ada") session = asCookies(headers);
	}
	vi.clearAllMocks();
});

afterEach(() => {
	vi.restoreAllMocks();
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

describe("the delete account action", () => {
	it("deletes the signed-in account, signs out and goes home with a notice", async () => {
		const response = await submit(PASSWORD);
		if (!(response instanceof Response)) throw new Error("expected a redirect");

		expect(await emails()).toEqual(["bob@example.test"]);
		expect(response.headers.get("location")).toBe("/");
		const cookies = response.headers.getSetCookie();
		const expired = cookies.filter((cookie) => cookie.includes("Max-Age=0"));
		expect(expired.join()).toContain("session_token");
		expect(expired.join()).toContain("session_data");
		expect(cookies.some((cookie) => cookie.startsWith("flash="))).toBe(true);
	});

	it.each([
		["a wrong password", "wrong"],
		["no password", ""],
	])("changes nothing on %s", async (_, password) => {
		expect(await submit(password)).toMatchObject({
			init: { status: 400 },
			data: { error: expect.any(String) },
		});
		expect(await emails()).toHaveLength(2);
		expect(mocks.deleteUserFiles).not.toHaveBeenCalled();
	});

	it("stops counting guesses after five, even with the right password", async () => {
		for (let i = 0; i < 5; i++) await submit("wrong");
		expect(await submit(PASSWORD)).toMatchObject({ init: { status: 429 } });
		expect(await emails()).toHaveLength(2);
	});

	it("keeps the account when its files can't be deleted", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		mocks.deleteUserFiles.mockRejectedValueOnce(new Error("storage is down"));
		expect(await submit(PASSWORD)).toMatchObject({ init: { status: 500 } });
		expect(await emails()).toHaveLength(2);
	});

	it("sends someone already deleted on another device to sign in", async () => {
		await submit(PASSWORD);
		// The cached session cookie still names the account for a minute.
		const again = await submit(PASSWORD);
		if (!(again instanceof Response)) throw new Error("expected a redirect");
		expect(again.headers.get("location")).toBe("/login");
		// Or the sign-in page would bounce them back to the dashboard.
		expect(again.headers.get("set-cookie")).toMatch(
			/session_data=;[^,]*Max-Age=0/,
		);
	});

	it("refuses a demo visitor", async () => {
		const cookie = (await demo.startDemoCookie()).split(";")[0];
		expect(await submit(PASSWORD, cookie)).toMatchObject({
			init: { status: 403 },
		});
		expect(mocks.deleteUserFiles).not.toHaveBeenCalled();
	});
});

describe("the browser's own copy of unfinished work", () => {
	type Args = Parameters<typeof route.clientAction>[0];
	const run = (serverAction: () => Promise<unknown>) =>
		// Only `serverAction` is read.
		route.clientAction({ serverAction } as Partial<Args> as Args);

	it("goes with the account", async () => {
		const home = redirect("/");
		await expect(
			run(async () => {
				throw home;
			}),
		).rejects.toBe(home);
		expect(mocks.dropAllKeptDrafts).toHaveBeenCalledOnce();
		expect(mocks.forgetAllUploadFiles).toHaveBeenCalledOnce();
	});

	it("survives a session that ended before anything was deleted", async () => {
		const signIn = redirect("/login");
		await expect(
			run(async () => {
				throw signIn;
			}),
		).rejects.toBe(signIn);
		expect(mocks.dropAllKeptDrafts).not.toHaveBeenCalled();
		expect(mocks.forgetAllUploadFiles).not.toHaveBeenCalled();
	});

	it("survives a mistyped password", async () => {
		await run(async () => ({ error: "That password isn't right." }));
		expect(mocks.dropAllKeptDrafts).not.toHaveBeenCalled();
		expect(mocks.forgetAllUploadFiles).not.toHaveBeenCalled();
	});
});
