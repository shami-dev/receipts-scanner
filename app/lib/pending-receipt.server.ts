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
	/** How this row came to exist. */
	source: "upload" | "email";
	/** The sender's address, for an `"email"`-sourced row. */
	sourceFrom: string | null;
	/** The email's subject line, for an `"email"`-sourced row. */
	sourceSubject: string | null;
	createdAt: Date;
	expiresAt: Date;
};

/**
 * The handoff between `/upload` and `/to-review/receipt` — the To review queue.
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
		source: row.source,
		sourceFrom: row.sourceFrom,
		sourceSubject: row.sourceSubject,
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
	source?: "upload" | "email";
	sourceFrom?: string;
	sourceSubject?: string;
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
		source: entry.source ?? "upload",
		sourceFrom: entry.sourceFrom ?? null,
		sourceSubject: entry.sourceSubject ?? null,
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

async function fetchPendingReceipts(
	userId: string,
): Promise<PendingReceiptEntry[]> {
	await cleanupExpired(userId);

	const rows = await db.query.pendingReceipts.findMany({
		where: eq(pendingReceipts.userId, userId),
		// `createdAt` has whole-second precision, and a batch's rows are created
		// concurrently, so ties are common. `id` breaks them — arbitrarily, but
		// the same way on every read, so the review page's "2 of 5" and the
		// review it moves to next always agree with the order `/to-review` shows.
		orderBy: (table, { asc }) => [asc(table.createdAt), asc(table.id)],
	});
	const now = Date.now();
	return rows.filter((row) => row.expiresAt.getTime() > now).map(toEntry);
}

/**
 * Per-navigation cache for {@link listPendingReceipts} — the app layout's nav
 * badge and a page under it (e.g. `/to-review`) both read this user's queue on
 * the same request, and without this it was two round trips to the same
 * rows. Same shape as `peekDailyQuota`'s cache in `rate-limit.server.ts`.
 */
const pendingReceiptsCache = new WeakMap<
	Request,
	Map<string, Promise<PendingReceiptEntry[]>>
>();

/**
 * Every review this user still has open, oldest first.
 *
 * Five files upload as five independent rows, and until now nothing could
 * reach the second one: a review was only ever addressable by the token the
 * upload redirected to. This is what turns those rows into a queue — `/to-review`
 * lists them, and the review page reads the same order to know it is
 * "Receipt 2 of 5" and where to go next, so a batch abandoned halfway can be
 * finished days later, which the 30-day TTL is what makes safe.
 *
 * Ordered by `createdAt` so the queue matches the order the files were
 * selected in, and filtered by expiry on read like every other query here.
 * Pass `request` to share one fetch with every other caller reading this
 * user's queue on the same navigation.
 */
export async function listPendingReceipts(
	userId: string,
	{ request }: { request?: Request } = {},
): Promise<PendingReceiptEntry[]> {
	if (!request) return fetchPendingReceipts(userId);

	let forRequest = pendingReceiptsCache.get(request);
	if (!forRequest) {
		forRequest = new Map();
		pendingReceiptsCache.set(request, forRequest);
	}
	let promise = forRequest.get(userId);
	if (!promise) {
		promise = fetchPendingReceipts(userId);
		forRequest.set(userId, promise);
	}
	return promise;
}

/** How many reviews are waiting — the nav badge's count, cached the same way. */
export async function countPendingReceipts(
	userId: string,
	options: { request?: Request } = {},
): Promise<number> {
	const entries = await listPendingReceipts(userId, options);
	return entries.length;
}

/**
 * Ends a review without touching Cloudinary.
 *
 * Called once the receipt is saved, where the blob must outlive the row as the
 * record that dedupes re-uploads — and when a user with a live review chooses
 * "start over", where the blob is not stale at all: it is content-addressed,
 * so the file the browser just re-uploaded is the very same file, and deleting
 * it would delete the bytes the fresh extraction is about to read.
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

/**
 * Ends a review and reclaims the file with it — the "this is not a receipt I
 * want" choice on the review screen.
 *
 * The blob goes because nothing else will ever reference it: a pending row is
 * by construction not a saved receipt (the ingest pre-flight resolves an
 * already-saved file to `saved` and never opens a second review for it), so
 * the row is the blob's only owner. Leaving it would reserve that file's
 * content hash as a false duplicate for the next 30 days.
 *
 * The delete is best-effort for the same reason expiry's is: a surviving blob
 * costs storage, while failing the request would cost the user their choice.
 */
export async function discardPendingReceipt(
	token: string,
	userId: string,
): Promise<void> {
	const deleted = await db
		.delete(pendingReceipts)
		.where(
			and(eq(pendingReceipts.id, token), eq(pendingReceipts.userId, userId)),
		)
		.returning();

	await Promise.all(
		deleted.map((row) => deleteBlobBestEffort(row.cloudinaryPublicId)),
	);
}
