import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import type {
	IngestFailureReason,
	IngestFix,
} from "~/lib/receipt-ingest.server";
import { db, schema } from "../../db";

const { lastUploadBatch } = schema;

/**
 * "The last batch" a user submitted on `/upload` — persisted so its failures
 * survive a page reload and can still be replaced, retried or removed.
 *
 * Only `failed` is read back. What scanned became a review, and reviews live in
 * the To review list (`pending_receipts`); `ok` is still written as the record of what
 * the batch produced, but nothing reads it.
 *
 * One row per user, upserted on every completed batch — not a history log.
 * See the doc comment on `lastUploadBatch` in `db/schema.ts` for why.
 */

/**
 * A file that became a review, and the token that opens it.
 *
 * Write-only since reviews moved to the To review list: kept in the row as a record of
 * what the batch scanned, never read back. Rows written earlier may also carry
 * a `status` (`"saved" | "discarded"`) — ignored along with the rest.
 */
export type BatchOkEntry = {
	filename: string;
	token: string;
	needsReviewCount: number;
};

/** A file that did not, why, and what its row should offer next. */
export type BatchFailedEntry = {
	filename: string;
	message: string;
	fix: IngestFix;
	/**
	 * What the row is called. `fix` says only what to offer next, and four
	 * unrelated failures share `"replace"`, so it cannot name any of them.
	 *
	 * Optional because it is absent forever on a row written before this field
	 * existed, where `/upload`
	 * falls back to the old generic wording rather than guessing which of the
	 * four it was.
	 */
	reason?: IngestFailureReason;
	/**
	 * Set by {@link dismissBatchFailedEntry} when the user clears this one row.
	 *
	 * The entry is marked, never removed: the batch is a record of what ran and
	 * its scan was charged either way — only the row stops being listed.
	 * Keeping it also keeps every later entry at the index it was dismissed
	 * by.
	 */
	dismissed?: true;
};

export type LastUploadBatch = {
	createdAt: Date;
	ok: BatchOkEntry[];
	failed: BatchFailedEntry[];
	/** Opaque — pass back unchanged to `dismissLastUploadBatch`. */
	version: string;
};

/**
 * Upserts this user's last-batch row. Always clears any prior dismissal — a
 * fresh batch is never born already dismissed — and mints a fresh `version`.
 */
export async function setLastUploadBatch(
	userId: string,
	batch: {
		ok: BatchOkEntry[];
		failed: BatchFailedEntry[];
	},
): Promise<void> {
	const values = {
		createdAt: new Date(),
		ok: batch.ok,
		failed: batch.failed,
		dismissedAt: null,
		version: randomUUID(),
	};
	await db
		.insert(lastUploadBatch)
		.values({ userId, ...values })
		.onConflictDoUpdate({
			target: lastUploadBatch.userId,
			set: values,
		});
}

/** `undefined` when there is no batch, or the one on record was dismissed. */
export async function getLastUploadBatch(
	userId: string,
): Promise<LastUploadBatch | undefined> {
	const row = await db.query.lastUploadBatch.findFirst({
		where: and(
			eq(lastUploadBatch.userId, userId),
			isNull(lastUploadBatch.dismissedAt),
		),
	});
	if (!row) return undefined;
	return {
		createdAt: row.createdAt,
		// Written by `setLastUploadBatch` from these same types and read back by
		// the same process family; the columns are opaque JSON to the driver,
		// same convention as `pendingReceipts.extracted`.
		ok: row.ok as BatchOkEntry[],
		failed: row.failed as BatchFailedEntry[],
		version: row.version,
	};
}

/**
 * Hides the panel until the next batch replaces it.
 *
 * `expectedVersion` must match the row's current `version`, so a dismiss
 * request built from a stale page (an old tab, or a race with a fresh batch
 * that just landed) is a no-op instead of clobbering a batch the user never
 * actually saw. `createdAt` can't serve this purpose on its own — this
 * schema's `timestamp` columns only have whole-second precision, so two
 * batches completing in the same second would be indistinguishable by
 * timestamp alone.
 */
export async function dismissLastUploadBatch(
	userId: string,
	expectedVersion: string,
): Promise<void> {
	await db
		.update(lastUploadBatch)
		.set({ dismissedAt: new Date() })
		.where(
			and(
				eq(lastUploadBatch.userId, userId),
				eq(lastUploadBatch.version, expectedVersion),
			),
		);
}

/**
 * Clears one failed row from `/upload`'s "Couldn't scan" panel, leaving the
 * rest of the batch alone.
 *
 * Addressed by index into `failed`, because a failed entry has nothing else to
 * name it by: it has no token, and a filename is not unique within a batch —
 * two files with the same name and different content hashes are two entries.
 * The index is stable for the life of the batch precisely because a dismissed
 * entry is marked rather than spliced out.
 *
 * Guarded on `expectedVersion`, like {@link dismissLastUploadBatch}: a request
 * built from a stale page — an old tab, a race with a fresher batch — matches
 * nothing, which is also what stops an index from the batch the user was
 * looking at being applied to the one that replaced it.
 *
 * One statement, touching one JSON path, rather than a read followed by a
 * write-back of the whole array — the shape `consumeDailyQuota` already uses
 * for a guarded mutation. Every row carries its own fetcher, so two Removes
 * can be in flight at once, and `version` does not change here (a dismiss is
 * not a new batch), so it cannot arbitrate between them: read the array, mark
 * one entry, write it all back, and the second request — which read before the
 * first one wrote — would put the row it cleared straight back on the page.
 * Setting one path leaves every other entry to whoever else is writing it.
 */
export async function dismissBatchFailedEntry(
	userId: string,
	expectedVersion: string,
	index: number,
): Promise<void> {
	if (!Number.isInteger(index) || index < 0) return;

	await db
		.update(lastUploadBatch)
		.set({
			failed: sql`json_set(${lastUploadBatch.failed}, ${`$[${index}].dismissed`}, json('true'))`,
		})
		.where(
			and(
				eq(lastUploadBatch.userId, userId),
				eq(lastUploadBatch.version, expectedVersion),
				// The upper bound belongs in the statement too, not in a read
				// before it: `json_set` given an index past the end would append
				// a stray entry rather than do nothing.
				sql`json_array_length(${lastUploadBatch.failed}) > ${index}`,
			),
		);
}
