import { randomUUID } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { deleteReceiptFile } from "~/lib/cloudinary.server";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { db, schema } from "../../db";

const { pendingReceipts } = schema;

export const PENDING_TTL_MS = 60 * 60 * 1000; // 1 hour

export type PendingReceiptEntry = {
	id: string;
	filename: string;
	/** Cloudinary `public_id` of the file, uploaded before the review starts. */
	cloudinaryPublicId: string;
	/** Detected MIME type of the uploaded file, e.g. "application/pdf". */
	contentType: string;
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
		// Written by `setPendingReceipt` from a parsed extraction and read back
		// by the same process family; the column is opaque JSON to the driver.
		extracted: row.extracted as ExtractedReceipt,
		createdAt: row.createdAt,
		expiresAt: row.expiresAt,
	};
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
		expired.map(async (row) => {
			try {
				await deleteReceiptFile(row.cloudinaryPublicId);
			} catch {
				// Best effort: the row is already gone, and a surviving blob only
				// costs storage plus a false duplicate on re-upload. Failing the
				// caller's upload over it would be worse.
			}
		}),
	);
}

export async function setPendingReceipt(entry: {
	userId: string;
	filename: string;
	cloudinaryPublicId: string;
	contentType: string;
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
