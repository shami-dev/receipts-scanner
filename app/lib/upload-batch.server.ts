import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import type {
	IngestFailureReason,
	IngestFix,
} from "~/lib/receipt-ingest.server";
import { db, schema } from "../../db";

const { lastUploadBatch } = schema;

/**
 * "The last batch" a user submitted on `/upload` — persisted so its results
 * survive a page reload, and so a fully-successful batch (which redirects
 * straight into the first review today) is still visible if the user comes
 * back to `/upload` later.
 *
 * One row per user, upserted on every completed batch — not a history log.
 * See the doc comment on `lastUploadBatch` in `db/schema.ts` for why.
 */

/** How a file's review actually ended. Absent while it is still open. */
export type BatchEntryStatus = "saved" | "discarded";

/** A file that became a review, and the token that opens it. */
export type BatchOkEntry = {
	filename: string;
	token: string;
	needsReviewCount: number;
	/**
	 * Set by {@link markBatchEntryOutcome} once the review is saved or
	 * discarded — omitted while it is still open. Absent forever on a row
	 * written before this field existed; `/upload` falls back to a generic
	 * label for those rather than guessing which way a finished one went.
	 */
	status?: BatchEntryStatus;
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
	 * Optional for the same reason `status` is on {@link BatchOkEntry}: absent
	 * forever on a row written before this field existed, where `/upload`
	 * falls back to the old generic wording rather than guessing which of the
	 * four it was.
	 */
	reason?: IngestFailureReason;
	/**
	 * Set by {@link dismissBatchFailedEntry} when the user clears this one row.
	 *
	 * The entry is marked, never removed: the batch is a record of what ran and
	 * its scan was charged either way, so the counts and the "All N scans
	 * counted" line still cover it — only the row stops being listed. Keeping
	 * it also keeps every later entry at the index it was dismissed by.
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

export type BatchProgress = {
	/**
	 * 1-based position of the current review among the batch's reviews, in the
	 * order the files were selected. Everything the strip shows is framed off
	 * this and `total` so the ordinal, the segmented bar and the "done / to go"
	 * counts can never contradict each other.
	 */
	position: number;
	/** How many reviews the batch produced. */
	total: number;
	/** When the batch was uploaded. */
	uploadedAt: Date;
	/**
	 * The next still-pending review to jump to on "Skip for now", or `null`
	 * when this is the only one left open.
	 */
	skipToToken: string | null;
};

/**
 * The next still-pending review in `batch` after `currentToken`, or `null`
 * when none of the batch's other files are still open. Shared by "Skip for
 * now" (which needs it alongside the rest of `batchProgress`) and by finishing
 * a review via save or discard (which needs only this): both want the same
 * "stay inside this batch" rule, not the user's globally oldest pending
 * review — a leftover from an earlier sitting would otherwise get pulled into
 * a batch it was never part of.
 *
 * `undefined` when there is no batch on record or `currentToken` is not one of
 * its files — the common single-file-upload case.
 */
export function nextPendingBatchToken(
	batch: LastUploadBatch | undefined,
	currentToken: string,
	pendingIds: ReadonlySet<string>,
): string | null | undefined {
	if (!batch) return undefined;

	const tokens = batch.ok.map((entry) => entry.token);
	const index = tokens.indexOf(currentToken);
	if (index === -1) return undefined;

	// Prefer the next unfinished review after this one; fall back to the
	// earliest one before it, so this keeps moving even once the queue has
	// been worked out of order.
	return (
		tokens.slice(index + 1).find((token) => pendingIds.has(token)) ??
		tokens.slice(0, index).find((token) => pendingIds.has(token)) ??
		null
	);
}

/**
 * Where the current review sits within the batch it came from, or `undefined`
 * when there is no batch on record or this review is not one of its files — the
 * common single-file-upload case. `pendingIds` is used only to pick the Skip
 * target: the next batch token that is still unfinished.
 */
export function batchProgress(
	batch: LastUploadBatch | undefined,
	currentToken: string,
	pendingIds: ReadonlySet<string>,
): BatchProgress | undefined {
	if (!batch) return undefined;

	const tokens = batch.ok.map((entry) => entry.token);
	const index = tokens.indexOf(currentToken);
	if (index === -1) return undefined;

	const skipToToken = nextPendingBatchToken(batch, currentToken, pendingIds);
	if (skipToToken === undefined) return undefined;

	return {
		position: index + 1,
		total: tokens.length,
		uploadedAt: batch.createdAt,
		skipToToken,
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
 * Clears one failed row from the "This batch" panel, leaving the rest of the
 * batch — and its counts — alone.
 *
 * Until now the only way to get rid of a failure you had decided not to act on
 * was to dismiss the whole panel, which also took away the "Review" links for
 * the files that did scan.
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

/**
 * Records how a batch's review actually ended, so `/upload`'s "This batch"
 * panel can say "Saved" or "Discarded" instead of a dead "Review" link
 * pretending nothing happened.
 *
 * A no-op when `token` isn't in the user's current batch row — either it was
 * a single-file upload with no batch on record, or a newer batch has already
 * replaced the one this review belonged to. That check alone isn't enough to
 * rule out a newer batch landing in the gap between the read and the write
 * below, though (two tabs, or a re-upload racing a review from an older
 * batch) — so, like `dismissLastUploadBatch`, the update is guarded on the
 * `version` this function just read: if a fresher batch already replaced the
 * row, the update matches nothing rather than overwriting that batch's `ok`
 * with a stale array computed from the one it replaced.
 */
export async function markBatchEntryOutcome(
	userId: string,
	token: string,
	status: BatchEntryStatus,
): Promise<void> {
	const row = await db.query.lastUploadBatch.findFirst({
		where: eq(lastUploadBatch.userId, userId),
	});
	if (!row) return;

	const ok = row.ok as BatchOkEntry[];
	const index = ok.findIndex((entry) => entry.token === token);
	if (index === -1) return;

	const nextOk = [...ok];
	nextOk[index] = { ...nextOk[index], status };
	await db
		.update(lastUploadBatch)
		.set({ ok: nextOk })
		.where(
			and(
				eq(lastUploadBatch.userId, userId),
				eq(lastUploadBatch.version, row.version),
			),
		);
}
