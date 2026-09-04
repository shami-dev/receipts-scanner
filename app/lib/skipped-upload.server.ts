import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { deleteReceiptFileBestEffort } from "~/lib/cloudinary.server";
import { findReceiptBySourcePublicId } from "~/lib/receipts.server";
import { db, schema } from "../../db";

const { skippedUploads, pendingReceipts } = schema;

// Matches `PENDING_TTL_MS` (`pending-receipt.server.ts`): long enough that
// "Scan anyway" is never blocked by a clock, short enough that an ignored
// near-duplicate doesn't sit in Cloudinary forever.
export const SKIPPED_UPLOAD_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Tracks the Cloudinary blob for a file `partitionByNearDuplicate` excluded
 * from scanning.
 *
 * A skipped file is uploaded (it is content-addressed, so the match itself
 * depends on the blob already being there for "Scan anyway" to reuse) but
 * never becomes a `pending_receipts` row — so without this, nothing ever
 * reclaims it. This is that ownership: `recordSkippedUpload` claims it,
 * `clearSkippedUpload` releases it the moment the file is actually ingested,
 * and `sweepExpiredSkippedUploads` reclaims whatever is left after the TTL,
 * called lazily on the next batch like every other cleanup in this codebase
 * (there is no cron).
 */

/**
 * Drops this user's expired skipped-upload rows and the Cloudinary blobs they
 * own. Scoped to one user like every other query here.
 *
 * Before deleting a row's blob, this re-checks that nothing has since claimed
 * it: `clearSkippedUpload` is best-effort, and its own call can race a
 * concurrent `recordSkippedUpload` for the same file (e.g. a "Scan anyway"
 * retry landing between another attempt's extraction and its clear). Either
 * one can leave a row here that no longer names an orphan — a pending review
 * or a saved receipt can own this exact blob by the time the TTL expires.
 * Checked here rather than by making every writer race-proof, since this is
 * the one place a wrong answer is irreversible.
 *
 * The pending-review half of that check is a direct query against
 * `pending_receipts` rather than a call to `findPendingReceiptByPublicId`
 * (`~/lib/pending-receipt.server`): that module calls `clearSkippedUpload`
 * below, and importing it from here as well would make the two modules
 * circular. Existence is all this needs — whether that row is itself expired
 * is that module's own TTL to enforce, not this one's to duplicate.
 */
export async function sweepExpiredSkippedUploads(
	userId: string,
): Promise<void> {
	const expired = await db
		.delete(skippedUploads)
		.where(
			and(
				eq(skippedUploads.userId, userId),
				lte(skippedUploads.expiresAt, new Date()),
			),
		)
		.returning();

	await Promise.all(
		expired.map(async (row) => {
			const [pending, saved] = await Promise.all([
				db.query.pendingReceipts.findFirst({
					where: and(
						eq(pendingReceipts.userId, userId),
						eq(pendingReceipts.cloudinaryPublicId, row.cloudinaryPublicId),
					),
					columns: { id: true },
				}),
				findReceiptBySourcePublicId(userId, row.cloudinaryPublicId),
			]);
			if (pending || saved) return;
			await deleteReceiptFileBestEffort(row.cloudinaryPublicId);
		}),
	);
}

/**
 * Claims (or renews) ownership of a skipped file's blob, giving it a fresh
 * 30-day TTL. Called once per file each time `partitionByNearDuplicate`
 * excludes it — including a repeat skip of the same file across batches,
 * where the upsert just pushes the expiry back out.
 */
export async function recordSkippedUpload(
	userId: string,
	cloudinaryPublicId: string,
): Promise<void> {
	const now = new Date();
	await db
		.insert(skippedUploads)
		.values({
			id: randomUUID(),
			userId,
			cloudinaryPublicId,
			createdAt: now,
			expiresAt: new Date(now.getTime() + SKIPPED_UPLOAD_TTL_MS),
		})
		.onConflictDoUpdate({
			target: [skippedUploads.userId, skippedUploads.cloudinaryPublicId],
			set: { expiresAt: new Date(now.getTime() + SKIPPED_UPLOAD_TTL_MS) },
		});
}

/**
 * Releases a file from pending-deletion tracking because it was actually
 * ingested — via "Scan anyway", or simply because it wasn't flagged this
 * time. A no-op if the file was never tracked.
 */
export async function clearSkippedUpload(
	userId: string,
	cloudinaryPublicId: string,
): Promise<void> {
	await db
		.delete(skippedUploads)
		.where(
			and(
				eq(skippedUploads.userId, userId),
				eq(skippedUploads.cloudinaryPublicId, cloudinaryPublicId),
			),
		);
}
