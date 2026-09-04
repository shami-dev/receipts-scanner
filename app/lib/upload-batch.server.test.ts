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

	it("round-trips skipped entries, defaulting to an empty list", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [],
			skipped: [
				{
					filename: "c.jpg",
					hash: "c".repeat(64),
					fileType: "jpeg",
					exact: false,
					matchedReceipt: {
						store: "Continente",
						transactionDate: "2026-08-20T00:00:00.000Z",
						totalPaidCents: 1500,
						currency: "EUR",
					},
				},
			],
		});

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			skipped: [{ filename: "c.jpg", exact: false }],
		});

		// A batch that never mentions `skipped` (every call site before this
		// existed) still reads back a usable list, not `undefined`.
		await uploadBatch.setLastUploadBatch(USER_ID, { ok: [], failed: [] });
		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({ skipped: [] });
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

describe("batchProgress", () => {
	const uploadedAt = new Date("2026-08-27T18:14:00Z");

	/** A `LastUploadBatch` whose `ok` entries carry the given tokens, in order. */
	function batch(tokens: string[]) {
		return {
			createdAt: uploadedAt,
			ok: tokens.map((token) => ({
				filename: `${token}.jpg`,
				token,
				needsReviewCount: 1,
			})),
			failed: [],
			skipped: [],
			version: "v1",
		};
	}

	it("is undefined when there is no batch on record", () => {
		expect(
			uploadBatch.batchProgress(undefined, "a", new Set(["a"])),
		).toBeUndefined();
	});

	it("is undefined when this review is not one of the batch's files", () => {
		expect(
			uploadBatch.batchProgress(batch(["a", "b"]), "x", new Set(["x"])),
		).toBeUndefined();
	});

	it("reports position and total from the file-selection order", () => {
		expect(
			uploadBatch.batchProgress(
				batch(["a", "b", "c", "d", "e"]),
				"b",
				new Set(["b", "c", "d", "e"]),
			),
		).toEqual({
			position: 2,
			total: 5,
			uploadedAt,
			skipToToken: "c",
		});
	});

	it("skips to the next unfinished review after this one", () => {
		// "c" is already done, so Skip jumps past it to "d".
		expect(
			uploadBatch.batchProgress(
				batch(["a", "b", "c", "d"]),
				"b",
				new Set(["b", "d"]),
			),
		).toMatchObject({ skipToToken: "d" });
	});

	it("falls back to an earlier unfinished review when none follow", () => {
		expect(
			uploadBatch.batchProgress(
				batch(["a", "b", "c"]),
				"c",
				new Set(["a", "c"]),
			),
		).toMatchObject({ skipToToken: "a" });
	});

	it("has no skip target when this is the only one left open", () => {
		expect(
			uploadBatch.batchProgress(batch(["a", "b", "c"]), "c", new Set(["c"])),
		).toMatchObject({ position: 3, total: 3, skipToToken: null });
	});
});

describe("nextPendingBatchToken", () => {
	const uploadedAt = new Date("2026-08-27T18:14:00Z");

	/** A `LastUploadBatch` whose `ok` entries carry the given tokens, in order. */
	function batch(tokens: string[]) {
		return {
			createdAt: uploadedAt,
			ok: tokens.map((token) => ({
				filename: `${token}.jpg`,
				token,
				needsReviewCount: 1,
			})),
			failed: [],
			skipped: [],
			version: "v1",
		};
	}

	it("is undefined when there is no batch on record", () => {
		expect(
			uploadBatch.nextPendingBatchToken(undefined, "a", new Set(["a"])),
		).toBeUndefined();
	});

	it("is undefined when the finished review was not one of the batch's files", () => {
		// A leftover review from an earlier sitting must never be pulled into a
		// batch it was never part of — the caller falls back to the dashboard
		// on `undefined`, not to some other unrelated pending review.
		expect(
			uploadBatch.nextPendingBatchToken(batch(["a", "b"]), "x", new Set(["x"])),
		).toBeUndefined();
	});

	it("moves to the next unfinished review after this one", () => {
		expect(
			uploadBatch.nextPendingBatchToken(
				batch(["a", "b", "c", "d"]),
				"b",
				new Set(["c", "d"]),
			),
		).toBe("c");
	});

	it("wraps to the earliest unfinished review when none follow", () => {
		expect(
			uploadBatch.nextPendingBatchToken(
				batch(["a", "b", "c"]),
				"c",
				new Set(["a"]),
			),
		).toBe("a");
	});

	it("is null once every other file in the batch is finished", () => {
		expect(
			uploadBatch.nextPendingBatchToken(
				batch(["a", "b", "c"]),
				"c",
				new Set([]),
			),
		).toBeNull();
	});
});

describe("markBatchEntryOutcome", () => {
	it("stamps the matching entry's status, leaving the rest untouched", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [
				{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 },
				{ filename: "b.jpg", token: "token-b", needsReviewCount: 0 },
			],
			failed: [],
		});

		await uploadBatch.markBatchEntryOutcome(USER_ID, "token-a", "discarded");

		const batch = await mustGetLastBatch(USER_ID);
		expect(batch.ok).toMatchObject([
			{ token: "token-a", status: "discarded" },
			{ token: "token-b" },
		]);
		// Untouched, not merely omitted from the match above.
		expect(batch.ok[1]?.status).toBeUndefined();
	});

	it("is a no-op when the token is not in the current batch", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [],
		});

		// A leftover review from an earlier sitting, or one from a batch that
		// has since been replaced — either way, nothing here to stamp.
		await uploadBatch.markBatchEntryOutcome(
			USER_ID,
			"token-unrelated",
			"saved",
		);

		const batch = await mustGetLastBatch(USER_ID);
		expect(batch.ok).toMatchObject([{ token: "token-a" }]);
		expect(batch.ok[0]?.status).toBeUndefined();
	});

	it("is a no-op when the user has no batch on record", async () => {
		await expect(
			uploadBatch.markBatchEntryOutcome(USER_ID, "token-a", "saved"),
		).resolves.toBeUndefined();
		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toBeUndefined();
	});

	it("stays scoped to the calling user", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [
				{ filename: "mine.jpg", token: "shared-token", needsReviewCount: 0 },
			],
			failed: [],
		});
		await uploadBatch.setLastUploadBatch(OTHER_USER_ID, {
			ok: [
				{ filename: "theirs.jpg", token: "shared-token", needsReviewCount: 0 },
			],
			failed: [],
		});

		await uploadBatch.markBatchEntryOutcome(
			OTHER_USER_ID,
			"shared-token",
			"discarded",
		);

		const mine = await mustGetLastBatch(USER_ID);
		expect(mine.ok).toMatchObject([{ token: "shared-token" }]);
		expect(mine.ok[0]?.status).toBeUndefined();

		await expect(
			uploadBatch.getLastUploadBatch(OTHER_USER_ID),
		).resolves.toMatchObject({
			ok: [{ token: "shared-token", status: "discarded" }],
		});
	});
});

describe("markSkippedEntryScanned", () => {
	const skippedEntry = (hash: string, filename: string) => ({
		filename,
		hash,
		fileType: "jpeg" as const,
		exact: false,
		matchedReceipt: {
			store: "Continente",
			transactionDate: "2026-08-20T00:00:00.000Z",
			totalPaidCents: 1500,
			currency: "EUR",
		},
	});

	it("moves the matching entry from skipped to ok, leaving the rest untouched", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [],
			skipped: [
				skippedEntry("hash-b", "b.jpg"),
				skippedEntry("hash-c", "c.jpg"),
			],
		});

		await uploadBatch.markSkippedEntryScanned(USER_ID, "hash-b", {
			filename: "b.jpg",
			token: "token-b",
			needsReviewCount: 0,
		});

		const batch = await mustGetLastBatch(USER_ID);
		expect(batch.ok).toMatchObject([
			{ token: "token-a" },
			{ token: "token-b" },
		]);
		expect(batch.skipped).toMatchObject([{ hash: "hash-c" }]);
	});

	it("is a no-op when the hash is not in the current batch's skipped list", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [],
			skipped: [skippedEntry("hash-b", "b.jpg")],
		});

		// Already scanned by an earlier click, or a stale page.
		await uploadBatch.markSkippedEntryScanned(USER_ID, "hash-unrelated", {
			filename: "x.jpg",
			token: "token-x",
			needsReviewCount: 0,
		});

		const batch = await mustGetLastBatch(USER_ID);
		expect(batch.ok).toMatchObject([{ token: "token-a" }]);
		expect(batch.skipped).toMatchObject([{ hash: "hash-b" }]);
	});

	it("is a no-op when the user has no batch on record", async () => {
		await expect(
			uploadBatch.markSkippedEntryScanned(USER_ID, "hash-a", {
				filename: "a.jpg",
				token: "token-a",
				needsReviewCount: 0,
			}),
		).resolves.toBeUndefined();
		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toBeUndefined();
	});

	it("ignores a resubmission that no longer matches the current batch", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [],
			skipped: [skippedEntry("hash-stale", "stale.jpg")],
		});

		// A fresh batch lands (e.g. a second "Scan anyway" click, or a new
		// upload) before this resubmission's write reaches the row.
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [
				{ filename: "fresh.jpg", token: "token-fresh", needsReviewCount: 0 },
			],
			failed: [],
		});

		await uploadBatch.markSkippedEntryScanned(USER_ID, "hash-stale", {
			filename: "stale.jpg",
			token: "token-stale",
			needsReviewCount: 0,
		});

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ token: "token-fresh" }],
		});
	});

	it("stays scoped to the calling user", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [],
			skipped: [skippedEntry("shared-hash", "mine.jpg")],
		});
		await uploadBatch.setLastUploadBatch(OTHER_USER_ID, {
			ok: [],
			failed: [],
			skipped: [skippedEntry("shared-hash", "theirs.jpg")],
		});

		await uploadBatch.markSkippedEntryScanned(OTHER_USER_ID, "shared-hash", {
			filename: "theirs.jpg",
			token: "token-theirs",
			needsReviewCount: 0,
		});

		const mine = await mustGetLastBatch(USER_ID);
		expect(mine.skipped).toMatchObject([{ hash: "shared-hash" }]);
		expect(mine.ok).toEqual([]);

		await expect(
			uploadBatch.getLastUploadBatch(OTHER_USER_ID),
		).resolves.toMatchObject({
			ok: [{ token: "token-theirs" }],
			skipped: [],
		});
	});
});
