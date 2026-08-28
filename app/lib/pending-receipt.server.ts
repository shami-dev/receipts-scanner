import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { deleteReceiptFile } from "~/lib/cloudinary.server";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { db, schema } from "../../db";

const { pendingReceipts } = schema;

// Long enough that a review is never lost to a clock — a draft left for weeks is
// still there. The TTL's real job is cleanup: `cleanupExpired` is the only thing
// that reclaims a Cloudinary blob whose review was abandoned, and it runs lazily
// on this user's next upload or review load (there is no cron).
export const PENDING_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type PendingReceiptEntry = {
	id: string;
	filename: string;
	/** Cloudinary `public_id` of the file, uploaded before the review starts. */
	cloudinaryPublicId: string;
	/** Detected MIME type of the uploaded file, e.g. "application/pdf". */
	contentType: string;
	/**
	 * Delivery URL of a screen-sized JPEG of the receipt, or `null` when
	 * Cloudinary produced none (and for rows written before previews existed).
	 */
	previewUrl: string | null;
	extracted: ExtractedReceipt;
	createdAt: Date;
	expiresAt: Date;
};

/**
 * The handoff between `/upload` and `/upload/review`.
 *
 * Under `vercelPreset()` the two requests routinely land on different lambdas,
 * so this state cannot live in the process that created it. It is a
 * `pending_receipts` row instead, and the PDF itself is already in Cloudinary
 * by the time a row exists — the token in the URL is the row id, and no
 * request carries the buffer.
 *
 * A row owns its Cloudinary blob until the receipt is saved: expiry deletes
 * both, so an abandoned review does not permanently reserve that file's
 * content hash, while a saved receipt keeps the blob as its dedupe record.
 */

type PendingRow = typeof pendingReceipts.$inferSelect;

function toEntry(row: PendingRow): PendingReceiptEntry {
	return {
		id: row.id,
		filename: row.filename,
		cloudinaryPublicId: row.cloudinaryPublicId,
		contentType: row.contentType,
		previewUrl: row.previewUrl,
		// Written by `setPendingReceipt` from a parsed extraction and read back
		// by the same process family; the column is opaque JSON to the driver.
		extracted: row.extracted as ExtractedReceipt,
		createdAt: row.createdAt,
		expiresAt: row.expiresAt,
	};
}

/**
 * Deletes a Cloudinary blob, swallowing any failure. A surviving blob only
 * costs storage plus a false duplicate on re-upload; failing the caller's
 * request over it would be worse. The row that referenced it is always gone
 * by the time this is called.
 */
async function deleteBlobBestEffort(publicId: string): Promise<void> {
	try {
		await deleteReceiptFile(publicId);
	} catch {
		// Intentionally ignored — see the doc comment.
	}
}

/**
 * Drops this user's expired rows and the Cloudinary blobs they own.
 *
 * Scoped to one user like every other query here, which is enough for the
 * case that matters: only the user who abandoned a review can be blocked by
 * the blob it left behind, and their next upload sweeps it. Rows are also
 * filtered by `expiresAt` on read, so anything this misses is inert rather
 * than visible.
 */
async function cleanupExpired(userId: string): Promise<void> {
	const expired = await db
		.delete(pendingReceipts)
		.where(
			and(
				eq(pendingReceipts.userId, userId),
				lte(pendingReceipts.expiresAt, new Date()),
			),
		)
		.returning();

	await Promise.all(
		expired.map((row) => deleteBlobBestEffort(row.cloudinaryPublicId)),
	);
}

export async function setPendingReceipt(entry: {
	userId: string;
	filename: string;
	cloudinaryPublicId: string;
	contentType: string;
	previewUrl?: string;
	extracted: ExtractedReceipt;
}): Promise<string> {
	await cleanupExpired(entry.userId);

	const id = randomUUID();
	const now = new Date();
	await db.insert(pendingReceipts).values({
		id,
		userId: entry.userId,
		filename: entry.filename,
		cloudinaryPublicId: entry.cloudinaryPublicId,
		contentType: entry.contentType,
		previewUrl: entry.previewUrl ?? null,
		extracted: entry.extracted,
		createdAt: now,
		expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
	});
	return id;
}

export async function getPendingReceipt(
	token: string,
	userId: string,
): Promise<PendingReceiptEntry | undefined> {
	await cleanupExpired(userId);

	const row = await db.query.pendingReceipts.findFirst({
		where: and(
			eq(pendingReceipts.id, token),
			eq(pendingReceipts.userId, userId),
		),
	});
	if (!row) return undefined;
	if (row.expiresAt.getTime() <= Date.now()) return undefined;
	return toEntry(row);
}

/**
 * Finds a live review for an already-uploaded PDF, so that re-uploading a file
 * whose review was abandoned resumes it instead of reporting a duplicate.
 */
export async function findPendingReceiptByPublicId(
	userId: string,
	cloudinaryPublicId: string,
): Promise<PendingReceiptEntry | undefined> {
	await cleanupExpired(userId);

	const row = await db.query.pendingReceipts.findFirst({
		where: and(
			eq(pendingReceipts.userId, userId),
			eq(pendingReceipts.cloudinaryPublicId, cloudinaryPublicId),
		),
	});
	if (!row) return undefined;
	if (row.expiresAt.getTime() <= Date.now()) return undefined;
	return toEntry(row);
}

/**
 * Discards a review *and* the Cloudinary blob it owns. Called when the user
 * re-uploads a file with a live review and explicitly chooses to start over:
 * the old draft (React-state-only, so its edits are already gone) and its
 * stored file are dropped so the fresh upload is not a duplicate of itself.
 */
export async function discardPendingReceipt(
	token: string,
	userId: string,
): Promise<void> {
	const [row] = await db
		.delete(pendingReceipts)
		.where(
			and(eq(pendingReceipts.id, token), eq(pendingReceipts.userId, userId)),
		)
		.returning();
	if (!row) return;
	await deleteBlobBestEffort(row.cloudinaryPublicId);
}

/**
 * Ends a review without touching Cloudinary. Called once the receipt is saved,
 * where the blob must outlive the row as the record that dedupes re-uploads.
 */
export async function deletePendingReceipt(
	token: string,
	userId: string,
): Promise<void> {
	await db
		.delete(pendingReceipts)
		.where(
			and(eq(pendingReceipts.id, token), eq(pendingReceipts.userId, userId)),
		);
}
