/** How a review ends, and how that is undone. */

import { waitUntil } from "@vercel/functions";
import { describeError } from "~/lib/describe-error";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	endPendingReceipts,
	listEndedReceipts,
	listOpenReceipts,
	listPendingReceipts,
	type PendingReceiptEntry,
	pendingReceiptReopening,
	pendingReceiptSaving,
	purgeEndedReceipts,
	UNDO_MS,
} from "~/lib/pending-receipt.server";
import { type ReceiptDraft, toExtractedReceipt } from "~/lib/receipt-draft";
import {
	listExistingReceiptIds,
	persistExtractedReceipts,
	receiptDeletion,
} from "~/lib/receipts.server";
import {
	openingDraft,
	openReview,
	reviewFacts,
} from "~/lib/review-opening.server";
import { reviewState } from "~/lib/review-questions";
import { wasStopped, writeAtomically } from "~/lib/write-atomically.server";
import { db } from "../../db";

/**
 * Saves a reviewed receipt and takes it off the To review list, both or
 * neither. False when it wasn't there any more: saved or discarded elsewhere a
 * moment ago. `draft` is the form as it was left, for the review to reopen with
 * if this is undone.
 *
 * The stored file is already in Cloudinary, and was checked against the user's
 * existing receipts, before the review page was ever rendered. All that is left
 * is to write the edited extraction with a pointer back to that file.
 */
export async function saveReview(
	pending: PendingReceiptEntry,
	userId: string,
	reviewed: ExtractedReceipt,
	draft: ReceiptDraft | null,
): Promise<boolean> {
	try {
		await persistExtractedReceipts(
			[
				{
					data: reviewed,
					source: {
						publicId: pending.cloudinaryPublicId,
						filename: pending.filename,
						contentType: pending.contentType,
					},
					// Read from the pending row, never from the browser: it is the
					// models' answer, which the browser has no say in.
					extraction: pending.extractionRecord && {
						record: pending.extractionRecord,
						source: pending.source,
					},
					first: (receiptId) =>
						pendingReceiptSaving(pending.id, userId, { receiptId, draft }),
				},
			],
			userId,
		);
		return true;
	} catch (error) {
		if (wasStopped(error)) return false;
		throw error;
	}
}

/**
 * Saves the ones of these that have nothing to check, as they are, and leaves
 * the rest waiting. Returns the saved ones.
 *
 * One after the other, and each looked at again: two photos of one receipt both
 * look fine until the first of them is saved. One parked part-way is somebody's
 * to finish, however good it looks.
 */
export async function saveReadyReviews(
	tokens: readonly string[],
	userId: string,
): Promise<string[]> {
	const waiting = await listPendingReceipts(userId);
	const saved: string[] = [];
	for (const entry of waiting) {
		if (!tokens.includes(entry.id) || entry.draft) continue;
		const review = await openReview(entry, userId);
		const draft = openingDraft(review);
		if (!reviewState(draft, reviewFacts(review)).isReady) continue;
		try {
			const isSaved = await saveReview(
				entry,
				userId,
				toExtractedReceipt(draft),
				null,
			);
			if (isSaved) saved.push(entry.id);
		} catch (error) {
			console.error(`Couldn't save a ready review: ${describeError(error)}`);
		}
	}
	return saved;
}

/**
 * Discards reviews, whose files follow once it is too late for Undo. Returns
 * the ones it did: a token that is gone already or someone else's is skipped.
 */
export async function discardReviews(
	tokens: readonly string[],
	userId: string,
): Promise<string[]> {
	const discarded = await endPendingReceipts(tokens, userId);
	purgeLater(userId, UNDO_MS + 1000);
	return discarded;
}

/**
 * Deletes what is past undoing after the answer is sent. Right away by default,
 * which a page does on its way for the ones a server that was stopped left
 * behind.
 */
export function purgeLater(userId: string, delayMs = 0): void {
	waitUntil(
		new Promise((resolve) => {
			// Never what keeps a server from closing down.
			setTimeout(resolve, delayMs).unref();
		})
			.then(() => purgeEndedReceipts(userId))
			.catch((error) => {
				console.error(`Couldn't delete ended reviews: ${describeError(error)}`);
			}),
	);
}

/**
 * Brings ended reviews back to the To review list as they were, and takes what
 * they were saved as out of the user's receipts. Returns the ones waiting
 * there now, so asking twice gives the same answer.
 *
 * One that was saved and whose receipt has been deleted since stays gone, as
 * its photo went with the receipt. What the save taught stays too: how a
 * printed name is filed, and where a product that it moved now is. The review
 * opens with the same answers in it, so saving it again changes nothing there.
 */
export async function undoReviews(
	tokens: readonly string[],
	userId: string,
): Promise<string[]> {
	const ended = await listEndedReceipts(tokens, userId);
	const saved = await listExistingReceiptIds(
		userId,
		ended.flatMap(({ receiptId }) => receiptId ?? []),
	);
	const back = ended.filter(
		({ receiptId }) => receiptId === null || saved.includes(receiptId),
	);
	if (back.length > 0) {
		const reopened = back.map(({ token }) => token);
		try {
			await writeAtomically([
				...pendingReceiptReopening(reopened, userId),
				...receiptDeletion(db, userId, saved),
			]);
		} catch (error) {
			// Gone for good since, or brought back by another tab.
			if (!wasStopped(error)) throw error;
		}
	}
	return listOpenReceipts(tokens, userId);
}
