import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { IngestFix } from "~/lib/receipt-ingest.server";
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

/** A file that became a review, and the token that opens it. */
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
	batch: { ok: BatchOkEntry[]; failed: BatchFailedEntry[] },
): Promise<void> {
	const values = {
		createdAt: new Date(),
		...batch,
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
		// Written by `setLastUploadBatch` from these same two types and read
		// back by the same process family; the columns are opaque JSON to the
		// driver, same convention as `pendingReceipts.extracted`.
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
