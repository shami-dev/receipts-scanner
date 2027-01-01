import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gt, inArray, max, not, sql } from "drizzle-orm";
import { deleteReceiptFile } from "~/lib/cloudinary.server";
import type { ExtractedReceipt, ExtractionRecord } from "~/lib/openai.server";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { parseReceiptDraft } from "~/lib/receipt-draft-schema";
import { stopIf, type WriteStatement } from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const { pendingReceipts } = schema;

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
	/**
	 * How `extracted` was produced, or `null` for a row written before this was
	 * recorded. Server-only: the review page never sends it to the browser.
	 */
	extractionRecord: ExtractionRecord | null;
	/**
	 * The review form's state when it was parked with "Review later", or
	 * `null` for one never parked — or parked in a shape that no longer parses,
	 * which then simply reopens fresh.
	 */
	draft: ReceiptDraft | null;
	/** How this row came to exist. */
	source: "upload" | "email";
	/** The sender's address, for an `"email"`-sourced row. */
	sourceFrom: string | null;
	/** The email's subject line, for an `"email"`-sourced row. */
	sourceSubject: string | null;
	createdAt: Date;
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
 * A row stays until the user saves or discards it — nothing expires it. It owns
 * its Cloudinary blob until then: discarding deletes both, so a rejected file
 * does not reserve its content hash, while a saved receipt keeps the blob as
 * its dedupe record.
 *
 * Ending a review doesn't delete the row at once, so that it can be undone. The
 * row is marked as ended instead ({@link endedDraft}), which hides it
 * from everything here, and goes a minute later ({@link purgeEndedReceipts}).
 */

type PendingRow = typeof pendingReceipts.$inferSelect;

/**
 * The mark of an ended review, around the draft it had. It lives in the `draft`
 * column rather than in one of its own: it lasts a minute, and this way a
 * database needs no migration before the code that writes it runs. Code from
 * before it existed reads it as a draft it can't parse, and shows the review as
 * a fresh one.
 */
type EndedMark = {
	/** When it ended, in Unix milliseconds. */
	at: number;
	/** The receipt it was saved as. Absent on a discarded one. */
	receiptId?: string;
	/**
	 * On a saved receipt that was deleted, and never was a review: its rows, for
	 * Undo to put back (`receipt-removal.server.ts`).
	 */
	deleted?: unknown;
};

const endedAt = sql<
	number | null
>`json_extract(${pendingReceipts.draft}, '$.ended.at')`;
const savedAs = sql<
	string | null
>`json_extract(${pendingReceipts.draft}, '$.ended.receiptId')`;

/** Whether a row is a deleted receipt, which To review has nothing to do with. */
const isDeletedReceipt = sql`json_extract(${pendingReceipts.draft}, '$.ended.deleted') is not null`;

/** Whether a review is still waiting, and not one that ended a moment ago. */
export const isOpenReview = sql`${endedAt} is null`;

/** How long a review can be undone after it ended. Longer than its toast is up. */
export const UNDO_MS = 60_000;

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
		// Same: written by `setPendingReceipt` from `extractReceiptFromFile`.
		extractionRecord: row.extractionRecord as ExtractionRecord | null,
		draft: row.draft == null ? null : parsedDraft(row.id, row.draft),
		source: row.source,
		sourceFrom: row.sourceFrom,
		sourceSubject: row.sourceSubject,
		createdAt: row.createdAt,
	};
}

/**
 * A stored draft, or `null` when it no longer fits today's shape — the
 * review then reopens fresh rather than breaking. Warned about (by row id,
 * never the payload) so a change that strands parked reviews shows up.
 */
function parsedDraft(id: string, stored: unknown): ReceiptDraft | null {
	const draft = parseReceiptDraft(stored);
	if (!draft) {
		console.warn(`Couldn't read the parked draft of pending receipt ${id}.`);
	}
	return draft;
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

export async function setPendingReceipt(entry: {
	userId: string;
	filename: string;
	cloudinaryPublicId: string;
	contentType: string;
	previewUrl?: string;
	extracted: ExtractedReceipt;
	extractionRecord?: ExtractionRecord;
	source?: "upload" | "email";
	sourceFrom?: string;
	sourceSubject?: string;
}): Promise<string> {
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
		extractionRecord: entry.extractionRecord ?? null,
		source: entry.source ?? "upload",
		sourceFrom: entry.sourceFrom ?? null,
		sourceSubject: entry.sourceSubject ?? null,
		createdAt: now,
	});
	return id;
}

export async function getPendingReceipt(
	token: string,
	userId: string,
): Promise<PendingReceiptEntry | undefined> {
	const row = await db.query.pendingReceipts.findFirst({
		where: and(
			eq(pendingReceipts.id, token),
			eq(pendingReceipts.userId, userId),
			isOpenReview,
		),
	});
	return row ? toEntry(row) : undefined;
}

/**
 * Parks a review part-way through: keeps the form's state on the row, for
 * the review page to reopen with. Overwrites any earlier draft — the newest
 * is the one the user left. A token that is gone or someone else's changes
 * nothing.
 */
export async function savePendingReceiptDraft(
	token: string,
	userId: string,
	draft: ReceiptDraft,
): Promise<void> {
	await db
		.update(pendingReceipts)
		.set({ draft })
		.where(
			and(
				eq(pendingReceipts.id, token),
				eq(pendingReceipts.userId, userId),
				isOpenReview,
			),
		);
}

/**
 * Finds a live review for an already-uploaded PDF, so that re-uploading a file
 * whose review was abandoned resumes it instead of reporting a duplicate.
 */
export async function findPendingReceiptByPublicId(
	userId: string,
	cloudinaryPublicId: string,
): Promise<PendingReceiptEntry | undefined> {
	const row = await db.query.pendingReceipts.findFirst({
		where: and(
			eq(pendingReceipts.userId, userId),
			eq(pendingReceipts.cloudinaryPublicId, cloudinaryPublicId),
			isOpenReview,
		),
	});
	return row ? toEntry(row) : undefined;
}

/**
 * The reviews open on any of these stored files, by token and file: what the
 * scans of them have turned up. Files with no review yet are simply absent.
 */
export async function listPendingReceiptsByPublicId(
	userId: string,
	cloudinaryPublicIds: readonly string[],
): Promise<{ token: string; publicId: string }[]> {
	return db
		.select({
			token: pendingReceipts.id,
			publicId: pendingReceipts.cloudinaryPublicId,
		})
		.from(pendingReceipts)
		.where(
			and(
				eq(pendingReceipts.userId, userId),
				inArray(pendingReceipts.cloudinaryPublicId, [...cloudinaryPublicIds]),
				isOpenReview,
			),
		);
}

async function fetchPendingReceipts(
	userId: string,
): Promise<PendingReceiptEntry[]> {
	const rows = await db.query.pendingReceipts.findMany({
		where: and(eq(pendingReceipts.userId, userId), isOpenReview),
		// `createdAt` has whole-second precision, and a batch's rows are created
		// concurrently, so ties are common. `id` breaks them — arbitrarily, but
		// the same way on every read, so the review page's "2 of 5" and the
		// review it moves to next always agree with the order `/to-review` shows.
		orderBy: (table, { asc }) => [asc(table.createdAt), asc(table.id)],
	});
	return rows.map(toEntry);
}

/**
 * Every review this user still has open, oldest first.
 *
 * Five files upload as five independent rows, and until now nothing could
 * reach the second one: a review was only ever addressable by the token the
 * upload redirected to. This is what turns those rows into a queue — `/to-review`
 * lists them, and the review page reads the same order to know it is
 * "Receipt 2 of 5" and where to go next, so a batch abandoned halfway can be
 * finished whenever the user comes back to it.
 *
 * Ordered by `createdAt` so the queue matches the order the files were
 * selected in. `/to-review` is the only caller that needs the full rows —
 * the nav badge and the review page's "next" logic only need ids, see
 * {@link countPendingReceipts} and {@link listPendingReceiptIds}.
 */
export async function listPendingReceipts(
	userId: string,
): Promise<PendingReceiptEntry[]> {
	return fetchPendingReceipts(userId);
}

/**
 * This queue's ids only, in the same order as {@link listPendingReceipts} —
 * for callers that only need to place a token in the queue (the review page's
 * "next" and "is there a next" logic) and would otherwise pull every row's
 * `extracted` JSON just to read `id`.
 */
export async function listPendingReceiptIds(userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: pendingReceipts.id })
		.from(pendingReceipts)
		.where(and(eq(pendingReceipts.userId, userId), isOpenReview))
		.orderBy(asc(pendingReceipts.createdAt), asc(pendingReceipts.id));
	return rows.map((row) => row.id);
}

/** How many reviews are waiting — the nav badge's count. A real `count(*)`,
 * not a fetch of every row's `extracted` JSON just to read `.length`. */
export async function countPendingReceipts(userId: string): Promise<number> {
	const [row] = await db
		.select({ value: count() })
		.from(pendingReceipts)
		.where(and(eq(pendingReceipts.userId, userId), isOpenReview));
	return row?.value ?? 0;
}

/**
 * The reviews an email brought in after `since` — what the arrival notice
 * counts — and when the newest of them arrived. `since` is null before the
 * user has ever been told, so every emailed review counts.
 */
export async function summarizeEmailedReceiptsSince(
	userId: string,
	since: Date | null,
): Promise<{ count: number; latestAt: Date | null }> {
	const [row] = await db
		.select({ value: count(), latestAt: max(pendingReceipts.createdAt) })
		.from(pendingReceipts)
		.where(
			and(
				eq(pendingReceipts.userId, userId),
				eq(pendingReceipts.source, "email"),
				isOpenReview,
				since ? gt(pendingReceipts.createdAt, since) : undefined,
			),
		);
	return { count: row?.value ?? 0, latestAt: row?.latestAt ?? null };
}

/**
 * Drops a review without touching Cloudinary, for a user with a live review who
 * chooses "start over". The blob is not stale: it is content-addressed, so the
 * file the browser just re-uploaded is the very same file, and deleting it would
 * delete the bytes the fresh extraction is about to read.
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
 * The mark of a review ending now, for its `draft` column. Without a draft of
 * its own it keeps the one the review was parked with.
 */
function endedDraft(receiptId?: string, draft: ReceiptDraft | null = null) {
	const mark: EndedMark = { at: Date.now(), receiptId };
	const kept = draft
		? sql`json(${JSON.stringify(draft)})`
		: sql`json(${pendingReceipts.draft})`;
	return sql`json_object('ended', json(${JSON.stringify(mark)}), 'draft', ${kept})`;
}

/**
 * Discards reviews: they leave the To review list now and the database a minute
 * later, which is how long they can be brought back. Returns the ones it did. A
 * token that is gone, ended already or someone else's is skipped, not an error.
 */
export async function endPendingReceipts(
	tokens: readonly string[],
	userId: string,
): Promise<string[]> {
	if (tokens.length === 0) return [];
	const ended = await db
		.update(pendingReceipts)
		.set({ draft: endedDraft() })
		.where(
			and(
				inArray(pendingReceipts.id, [...tokens]),
				eq(pendingReceipts.userId, userId),
				isOpenReview,
			),
		)
		.returning({ id: pendingReceipts.id });
	return ended.map(({ id }) => id);
}

/**
 * The statements that end a review as it is saved, to go first in the batch
 * that saves it. They stop that batch when the review isn't waiting any more:
 * one saved in another tab would be saved twice, and the photo of a discarded
 * one is about to be deleted.
 *
 * `draft` is the form as it was when Save was pressed, for the review to reopen
 * with.
 */
export function pendingReceiptSaving(
	token: string,
	userId: string,
	saved: { receiptId: string; draft: ReceiptDraft | null },
): WriteStatement[] {
	return [
		db
			.update(pendingReceipts)
			.set({ draft: endedDraft(saved.receiptId, saved.draft) })
			.where(
				and(
					eq(pendingReceipts.id, token),
					eq(pendingReceipts.userId, userId),
					isOpenReview,
				),
			),
		// The id is new, so only the update above can have put it there.
		stopIf(
			sql`not exists (select 1 from ${pendingReceipts} where ${pendingReceipts.id} = ${token} and ${savedAs} = ${saved.receiptId})`,
		),
	];
}

/** A review that ended a moment ago, and the receipt it was saved as, if any. */
export type EndedReceipt = { token: string; receiptId: string | null };

/** Which of these reviews ended and can still be brought back. */
export async function listEndedReceipts(
	tokens: readonly string[],
	userId: string,
): Promise<EndedReceipt[]> {
	return db
		.select({ token: pendingReceipts.id, receiptId: savedAs })
		.from(pendingReceipts)
		.where(
			and(
				inArray(pendingReceipts.id, [...tokens]),
				eq(pendingReceipts.userId, userId),
				not(isOpenReview),
				not(isDeletedReceipt),
			),
		);
}

/**
 * The statements that put ended reviews back in To review, each with the draft
 * it had. They go first in a batch, as a saved one's receipt has to go with it,
 * and stop it when one of these is gone by now: its receipt would be all that is
 * left of it.
 */
export function pendingReceiptReopening(
	tokens: readonly string[],
	userId: string,
): WriteStatement[] {
	const own = and(
		inArray(pendingReceipts.id, [...tokens]),
		eq(pendingReceipts.userId, userId),
	);
	return [
		db
			.update(pendingReceipts)
			.set({ draft: sql`json_extract(${pendingReceipts.draft}, '$.draft')` })
			.where(and(own, not(isOpenReview))),
		stopIf(
			sql`(select count(*) from ${pendingReceipts} where ${and(own, isOpenReview)}) <> ${tokens.length}`,
		),
	];
}

/** Which of these reviews are waiting, in To review order. */
export async function listOpenReceipts(
	tokens: readonly string[],
	userId: string,
): Promise<string[]> {
	const waiting = await listPendingReceiptIds(userId);
	return waiting.filter((id) => tokens.includes(id));
}

/** In place of a stored file's id, for a deleted receipt that has no file. */
const NO_FILE = "no-file:";

/**
 * The statements that keep a saved receipt for Undo as it is deleted. They go
 * before its rows do, and stop the batch when those are gone already.
 *
 * It lies where ended reviews do, and goes the same way, photo included. To
 * code from before this it is a review like any other, hence `extracted`.
 */
export function deletedReceiptKeeping(
	userId: string,
	receipt: {
		id: string;
		publicId: string | null;
		filename: string | null;
		contentType: string | null;
		extracted: ExtractedReceipt;
		/** Its rows, as JSON. */
		rows: unknown;
	},
): WriteStatement[] {
	const { id, extracted } = receipt;
	const publicId = receipt.publicId ?? `${NO_FILE}${id}`;
	const ended: EndedMark = { at: Date.now(), deleted: receipt.rows };
	return [
		// The review it was saved from a moment ago, which has the same file.
		endedReceiptRemoval(userId, publicId),
		db.insert(pendingReceipts).values({
			id,
			userId,
			cloudinaryPublicId: publicId,
			filename: receipt.filename ?? "receipt",
			contentType: receipt.contentType ?? "image/jpeg",
			extracted,
			draft: { ended },
		}),
	];
}

const deletedReceipt = (userId: string, id: string) =>
	and(
		eq(pendingReceipts.id, id),
		eq(pendingReceipts.userId, userId),
		isDeletedReceipt,
	);

/** The rows of a receipt deleted a moment ago, or null when it's too late. */
export async function findDeletedReceipt(
	userId: string,
	id: string,
): Promise<unknown> {
	const [row] = await db
		.select({ draft: pendingReceipts.draft })
		.from(pendingReceipts)
		.where(deletedReceipt(userId, id));
	return (
		(row?.draft as { ended: EndedMark } | undefined)?.ended.deleted ?? null
	);
}

/**
 * The statements that stop keeping a deleted receipt, as its rows are put back.
 * `first` stops the batch when it is gone by now, and its photo with it.
 */
export const deletedReceiptRelease = (
	userId: string,
	id: string,
): { first: WriteStatement; last: WriteStatement } => ({
	first: stopIf(
		sql`not exists (select 1 from ${pendingReceipts} where ${deletedReceipt(userId, id)})`,
	),
	last: db.delete(pendingReceipts).where(deletedReceipt(userId, id)),
});

/**
 * Deletes the reviews that can't be undone any more, and the files of the
 * discarded ones. A saved receipt keeps its file. Receipts deleted for good go
 * the same way as discarded ones.
 *
 * The blob of a discarded one goes because nothing else will ever reference it:
 * a pending row is by construction not a saved receipt (the ingest pre-flight
 * resolves an already-saved file to `saved` and never opens a second review for
 * it), so the row is the blob's only owner. Leaving it would reserve that
 * file's content hash as a false duplicate for good.
 */
export async function purgeEndedReceipts(
	userId: string,
	now = Date.now(),
): Promise<void> {
	const gone = await db
		.delete(pendingReceipts)
		.where(
			and(
				eq(pendingReceipts.userId, userId),
				sql`${endedAt} <= ${now - UNDO_MS}`,
			),
		)
		.returning({
			publicId: pendingReceipts.cloudinaryPublicId,
			receiptId: savedAs,
		});
	await Promise.all(
		gone
			.filter(
				({ receiptId, publicId }) =>
					receiptId === null && !publicId.startsWith(NO_FILE),
			)
			.map(({ publicId }) => deleteBlobBestEffort(publicId)),
	);
}

const endedReceiptRemoval = (userId: string, cloudinaryPublicId: string) =>
	db
		.delete(pendingReceipts)
		.where(
			and(
				eq(pendingReceipts.userId, userId),
				eq(pendingReceipts.cloudinaryPublicId, cloudinaryPublicId),
				not(isOpenReview),
			),
		);

/**
 * Forgets an ended review of a file that is being read again, or the deleted
 * receipt of it. Its row would stand in the way of the new review's, and its
 * purge would take the file that review is about.
 */
export async function forgetEndedReceipt(
	userId: string,
	cloudinaryPublicId: string,
): Promise<void> {
	await endedReceiptRemoval(userId, cloudinaryPublicId);
}
