import { describe, expect, it } from "vitest";
import { localDirectoryFor, resolveDbConfigFrom } from "./config";

const REMOTE = "libsql://example.turso.io";
const LOCAL = "file:db/data/local.db";

/** The filesystem is injected, so these tests never depend on the working directory. */
const dirPresent = { directoryExists: () => true };
const dirMissing = { directoryExists: () => false };

/** Everything not specifically about the filesystem assumes the directory is there. */
function resolve(
	overrides: Record<string, string | undefined>,
	deps = dirPresent,
) {
	return resolveDbConfigFrom(overrides as NodeJS.ProcessEnv, deps);
}

describe("resolveDbConfigFrom", () => {
	describe("deployed", () => {
		it("uses DB_URL when NODE_ENV marks the process as deployed", () => {
			expect(
				resolve({ NODE_ENV: "production", DB_URL: REMOTE, DB_AUTH_TOKEN: "t" }),
			).toEqual({ url: REMOTE, authToken: "t", isRemote: true });
		});

		it("treats VERCEL=1 alone as deployed", () => {
			expect(resolve({ VERCEL: "1", DB_URL: REMOTE })).toEqual({
				url: REMOTE,
				isRemote: true,
			});
		});

		// The regression this change exists for: a deployed process used to fall
		// back to `file:db/data/local.db`, which a serverless bundle does not
		// ship, so every route died on an unreadable libSQL error.
		it("throws instead of falling back to a local file when DB_URL is missing", () => {
			expect(() => resolve({ NODE_ENV: "production" })).toThrowError(
				/DB_URL is empty[\s\S]*deployed[\s\S]*scoped to this environment/,
			);
		});

		it("names the deployment signals it observed", () => {
			expect(() => resolve({ VERCEL: "1" })).toThrowError(
				/NODE_ENV=undefined[\s\S]*VERCEL=1/,
			);
		});

		it("throws even when DB_FILE_NAME is set — a local file is not a deployment fallback", () => {
			expect(() =>
				resolve({ NODE_ENV: "production", DB_FILE_NAME: LOCAL }),
			).toThrowError(/DB_URL is empty/);
		});

		it("treats a whitespace-only DB_URL as missing", () => {
			expect(() =>
				resolve({ NODE_ENV: "production", DB_URL: "   " }),
			).toThrowError(/DB_URL is empty/);
		});

		it("rejects a DB_URL that points at a local file", () => {
			expect(() =>
				resolve({ NODE_ENV: "production", DB_URL: LOCAL }),
			).toThrowError(/which is a local file/);
		});

		it("omits authToken when DB_AUTH_TOKEN is unset", () => {
			const config = resolve({ NODE_ENV: "production", DB_URL: REMOTE });
			expect(config).toEqual({ url: REMOTE, isRemote: true });
			expect("authToken" in config).toBe(false);
		});

		it("does not consult the filesystem when it resolves a remote database", () => {
			expect(
				resolve({ NODE_ENV: "production", DB_URL: REMOTE }, dirMissing),
			).toEqual({ url: REMOTE, isRemote: true });
		});
	});

	describe("explicit remote opt-in", () => {
		it("uses DB_URL under USE_REMOTE_DB", () => {
			expect(
				resolve({ USE_REMOTE_DB: "1", DB_URL: REMOTE, DB_AUTH_TOKEN: "t" }),
			).toEqual({ url: REMOTE, authToken: "t", isRemote: true });
		});

		it("throws pointing at .env.remote when the opt-in resolves no DB_URL", () => {
			expect(() => resolve({ USE_REMOTE_DB: "1" })).toThrowError(
				/USE_REMOTE_DB is set[\s\S]*\.env\.remote/,
			);
		});

		it.each([
			"0",
			"false",
			"",
			undefined,
		])("does not treat USE_REMOTE_DB=%j as an opt-in", (value) => {
			expect(resolve({ USE_REMOTE_DB: value, DB_URL: REMOTE })).toEqual({
				url: LOCAL,
				isRemote: false,
			});
		});
	});

	describe("development", () => {
		it("defaults to the local file", () => {
			expect(resolve({})).toEqual({ url: LOCAL, isRemote: false });
		});

		it("honours DB_FILE_NAME", () => {
			expect(resolve({ DB_FILE_NAME: "file:db/data/other.db" })).toEqual({
				url: "file:db/data/other.db",
				isRemote: false,
			});
		});

		// The guard from the original fix: dev must not reach production even
		// when `.env` still carries a remote URL.
		it("ignores a remote DB_URL rather than opening it", () => {
			expect(resolve({ DB_URL: REMOTE })).toEqual({
				url: LOCAL,
				isRemote: false,
			});
		});

		it("refuses a remote DB_FILE_NAME by name", () => {
			expect(() => resolve({ DB_FILE_NAME: REMOTE })).toThrowError(
				/Refusing to open the remote database/,
			);
		});

		it("masks credentials embedded in a refused URL", () => {
			expect(() =>
				resolve({ DB_FILE_NAME: "libsql://user:pw@host" }),
			).toThrowError(/\/\/\*\*\*@host/);
		});
	});

	// A deployment that exposes neither NODE_ENV=production nor VERCEL=1 is
	// indistinguishable from development, so it reaches the local branch. The
	// missing directory is the only remaining signal that this is not a dev box.
	describe("local database directory missing", () => {
		it("explains both causes instead of letting libSQL fail opaquely", () => {
			expect(() => resolve({}, dirMissing)).toThrowError(
				/directory db\/data\/ does not exist[\s\S]*If this is a deployment[\s\S]*npm run db:migrate/,
			);
		});

		it("checks the directory of an overridden DB_FILE_NAME", () => {
			expect(() =>
				resolve({ DB_FILE_NAME: "file:/var/data/app.db" }, dirMissing),
			).toThrowError(/\/var\/data\/ does not exist/);
		});

		it("passes when the directory is present", () => {
			expect(resolve({}, dirPresent)).toEqual({ url: LOCAL, isRemote: false });
		});
	});
});

describe("localDirectoryFor", () => {
	it.each([
		["file:db/data/local.db", "db/data"],
		["file:/var/data/app.db", "/var/data"],
		["file:local.db", "."],
		["file:db/data/local.db?mode=ro", "db/data"],
	])("maps %j to %j", (url, expected) => {
		expect(localDirectoryFor(url)).toBe(expected);
	});

	it("returns null for an in-memory database, which has no directory", () => {
		expect(localDirectoryFor(":memory:")).toBeNull();
	});
});
