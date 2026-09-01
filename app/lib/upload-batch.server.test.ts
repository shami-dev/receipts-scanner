import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * These run against a real (temporary, local) libSQL database rather than a
 * fake, because the thing under test is precisely that "the last batch"
 * survives outside the process and is a single upserted row, not a growing
 * log — an in-memory double would pass no matter what it did on conflict.
 */

const directory = mkdtempSync(join(tmpdir(), "upload-batch-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type UploadBatchModule = typeof import("~/lib/upload-batch.server");
type DbModule = typeof import("../../db");

let uploadBatch: UploadBatchModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	uploadBatch = await import("~/lib/upload-batch.server");
	({ db, schema } = await import("../../db"));

	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	await db.delete(schema.lastUploadBatch);
});

/** Reads back a batch that a test just set, failing loudly if it's missing. */
async function mustGetLastBatch(userId: string) {
	const batch = await uploadBatch.getLastUploadBatch(userId);
	if (!batch) throw new Error(`expected a last batch for ${userId}`);
	return batch;
}

describe("the last upload batch", () => {
	it("has nothing on record until a batch is set", async () => {
		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toBeUndefined();
	});

	it("round-trips ok and failed entries", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [
				{ filename: "b.jpg", message: "Could not read it.", fix: "replace" },
			],
		});

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [
				{ filename: "b.jpg", message: "Could not read it.", fix: "replace" },
			],
		});
	});

	it("replaces the row rather than growing a log", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "first.jpg", token: "token-1", needsReviewCount: 0 }],
			failed: [],
		});
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "second.jpg", token: "token-2", needsReviewCount: 0 }],
			failed: [],
		});

		const rows = await db.select().from(schema.lastUploadBatch);
		expect(rows).toHaveLength(1);

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ filename: "second.jpg", token: "token-2", needsReviewCount: 0 }],
		});
	});

	it("hides the batch once dismissed", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [],
		});
		const batch = await mustGetLastBatch(USER_ID);

		await uploadBatch.dismissLastUploadBatch(USER_ID, batch.version);

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toBeUndefined();
	});

	it("un-dismisses on the next batch", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [],
		});
		const first = await mustGetLastBatch(USER_ID);
		await uploadBatch.dismissLastUploadBatch(USER_ID, first.version);

		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "b.jpg", token: "token-b", needsReviewCount: 0 }],
			failed: [],
		});

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ filename: "b.jpg", token: "token-b", needsReviewCount: 0 }],
		});
	});

	it("ignores a dismiss that no longer matches the current batch", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [
				{ filename: "stale.jpg", token: "token-stale", needsReviewCount: 0 },
			],
			failed: [],
		});
		const stale = await mustGetLastBatch(USER_ID);

		// A newer batch lands (e.g. from a second tab) before the stale
		// dismiss request from the first tab is processed.
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [
				{ filename: "fresh.jpg", token: "token-fresh", needsReviewCount: 0 },
			],
			failed: [],
		});

		await uploadBatch.dismissLastUploadBatch(USER_ID, stale.version);

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [
				{ filename: "fresh.jpg", token: "token-fresh", needsReviewCount: 0 },
			],
		});
	});

	it("stays scoped to each user", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "mine.jpg", token: "token-mine", needsReviewCount: 0 }],
			failed: [],
		});
		await uploadBatch.setLastUploadBatch(OTHER_USER_ID, {
			ok: [
				{ filename: "theirs.jpg", token: "token-theirs", needsReviewCount: 0 },
			],
			failed: [],
		});
		const theirs = await mustGetLastBatch(OTHER_USER_ID);

		await uploadBatch.dismissLastUploadBatch(OTHER_USER_ID, theirs.version);

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ filename: "mine.jpg", token: "token-mine", needsReviewCount: 0 }],
		});
		await expect(
			uploadBatch.getLastUploadBatch(OTHER_USER_ID),
		).resolves.toBeUndefined();
	});
});
