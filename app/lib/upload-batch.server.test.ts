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
				{
					filename: "b.jpg",
					message: "Could not read it.",
					fix: "replace",
					reason: "unsupported",
				},
			],
		});

		await expect(
			uploadBatch.getLastUploadBatch(USER_ID),
		).resolves.toMatchObject({
			ok: [{ filename: "a.jpg", token: "token-a", needsReviewCount: 0 }],
			failed: [
				{
					filename: "b.jpg",
					message: "Could not read it.",
					fix: "replace",
					reason: "unsupported",
				},
			],
		});
	});

	// A row written before `reason` existed still reads back, with no reason
	// rather than a guessed one — `/upload` falls back to the generic wording
	// those entries were persisted with.
	it("reads back a failed entry that predates the reason field", async () => {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [
				{ filename: "old.jpg", message: "Could not read it.", fix: "replace" },
			],
		});

		const batch = await mustGetLastBatch(USER_ID);
		expect(batch.failed[0].reason).toBeUndefined();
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

describe("dismissing one failed row", () => {
	/** Two failures that share a filename — only their content hash differed. */
	async function batchWithTwoFailures() {
		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [{ filename: "ok.jpg", token: "token-ok", needsReviewCount: 2 }],
			failed: [
				{
					filename: "receipt.jpg",
					message: "Not a purchase.",
					fix: "replace",
					reason: "not-a-receipt",
				},
				{
					filename: "receipt.jpg",
					message: "Model unavailable.",
					fix: "retry",
					reason: "transient",
				},
			],
		});
		return mustGetLastBatch(USER_ID);
	}

	it("marks only the named row, and leaves the rest of the batch alone", async () => {
		const batch = await batchWithTwoFailures();

		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 0);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed[0].dismissed).toBe(true);
		expect(after.failed[1].dismissed).toBeUndefined();
		// The whole panel is still there: clearing a failure must not take the
		// "Review" links for the files that did scan away with it.
		expect(after.ok).toEqual([
			{ filename: "ok.jpg", token: "token-ok", needsReviewCount: 2 },
		]);
	});

	// Marked, not spliced out: the scan was charged, so the batch's own record
	// of what ran keeps it — and every later entry keeps the index a page
	// built before this dismiss would name it by.
	it("keeps the entry, and the positions of the ones after it", async () => {
		const batch = await batchWithTwoFailures();

		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 0);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed).toHaveLength(2);
		expect(after.failed[1].message).toBe("Model unavailable.");
	});

	// Each row has its own fetcher on the page, so two Removes can be in flight
	// at once. A read-modify-write of the whole array loses one of them: both
	// requests read the same `failed`, and the second write overwrites the
	// first one's mark, so a row the user cleared comes back.
	it("does not lose a dismiss to another one in flight", async () => {
		const batch = await batchWithTwoFailures();

		await Promise.all([
			uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 0),
			uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 1),
		]);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed.map((entry) => entry.dismissed)).toEqual([true, true]);
	});

	it("dismisses each row independently", async () => {
		const batch = await batchWithTwoFailures();

		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 1);
		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 0);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed.map((entry) => entry.dismissed)).toEqual([true, true]);
	});

	// The same guard `dismissLastUploadBatch` carries, and it matters more
	// here: without it an index from the batch the user was looking at would
	// be applied to whichever batch replaced it.
	it("ignores a dismiss built against a batch that has been replaced", async () => {
		const stale = await batchWithTwoFailures();

		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [
				{
					filename: "fresh.jpg",
					message: "Model unavailable.",
					fix: "retry",
					reason: "transient",
				},
			],
		});

		await uploadBatch.dismissBatchFailedEntry(USER_ID, stale.version, 0);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed[0].filename).toBe("fresh.jpg");
		expect(after.failed[0].dismissed).toBeUndefined();
	});

	it("ignores an index outside the batch", async () => {
		const batch = await batchWithTwoFailures();

		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 2);
		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, -1);
		await uploadBatch.dismissBatchFailedEntry(
			USER_ID,
			batch.version,
			Number.NaN,
		);

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed.map((entry) => entry.dismissed)).toEqual([
			undefined,
			undefined,
		]);
	});

	it("stays scoped to the user who owns the batch", async () => {
		const batch = await batchWithTwoFailures();
		await uploadBatch.setLastUploadBatch(OTHER_USER_ID, {
			ok: [],
			failed: [
				{
					filename: "theirs.jpg",
					message: "Model unavailable.",
					fix: "retry",
					reason: "transient",
				},
			],
		});

		await uploadBatch.dismissBatchFailedEntry(OTHER_USER_ID, batch.version, 0);

		const mine = await mustGetLastBatch(USER_ID);
		const theirs = await mustGetLastBatch(OTHER_USER_ID);
		expect(mine.failed[0].dismissed).toBeUndefined();
		expect(theirs.failed[0].dismissed).toBeUndefined();
	});

	// A fresh batch replaces the row outright, so nothing carries a stale
	// dismissal into it.
	it("does not survive into the next batch", async () => {
		const batch = await batchWithTwoFailures();
		await uploadBatch.dismissBatchFailedEntry(USER_ID, batch.version, 0);

		await uploadBatch.setLastUploadBatch(USER_ID, {
			ok: [],
			failed: [
				{
					filename: "next.jpg",
					message: "Model unavailable.",
					fix: "retry",
					reason: "transient",
				},
			],
		});

		const after = await mustGetLastBatch(USER_ID);
		expect(after.failed[0].dismissed).toBeUndefined();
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
