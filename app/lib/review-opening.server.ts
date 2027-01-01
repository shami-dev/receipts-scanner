/** A waiting receipt as the review page opens it, with all that is known today. */

import { isDemoUser } from "~/lib/demo.server";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { asPacksSold } from "~/lib/pack-size";
import type { PendingReceiptEntry } from "~/lib/pending-receipt.server";
import {
	createReceiptDraft,
	type ReceiptDraft,
	resumeReceiptDraft,
	toExtractedReceipt,
} from "~/lib/receipt-draft";
import {
	findPossibleDuplicateReceipt,
	getTypedPackSizesForUser,
	type PossibleDuplicateReceipt,
	withLearnedClassifications,
	withParkedUpToDate,
} from "~/lib/receipts.server";
import {
	type TypedPackSize,
	withRememberedPackSizes,
} from "~/lib/remembered-pack-sizes";
import {
	type DateSwap,
	seedWithDateSwap,
} from "~/lib/review-date-plausibility";
import type { ReviewFacts } from "~/lib/review-questions";
import { type ReviewTicket, reviewTickets } from "~/lib/to-review-rows";

export interface OpenedReview {
	/** The scan, on the likelier date and with what was learned since. */
	extracted: ExtractedReceipt;
	/** What the form was left with when the review was parked, or null. */
	parked: ReceiptDraft | null;
	/** The read date `extracted` was moved off, or null. */
	dateSwap: DateSwap | null;
	/** A saved receipt this one looks like a second copy of, or null. */
	possibleDuplicate: PossibleDuplicateReceipt | null;
}

/** The fields a content-level duplicate is matched on, from an extraction. */
export function duplicateCriteria({ store, receipt }: ExtractedReceipt) {
	return {
		storeName: store.name,
		transactionDate: new Date(receipt.transactionDate),
		totalPaidCents: receipt.totalPaidCents,
		currency: receipt.currency,
	};
}

/**
 * An extraction with packs read as a weight put right, each item's learned
 * classification, and the sizes typed on earlier purchases.
 *
 * Worked out when a review opens and not when the receipt is scanned, so that
 * a fix made on another receipt since then shows here too. The classification
 * is the one its learned alias would save an item under, so the page shows
 * exactly what Save writes.
 */
async function withWhatWasLearned(
	extracted: ExtractedReceipt,
	userId: string,
	typedSizes: () => Promise<TypedPackSize[]>,
): Promise<ExtractedReceipt> {
	const { receipt } = extracted;
	const [classified, sizes] = await Promise.all([
		withLearnedClassifications(
			{
				...extracted,
				receipt: { ...receipt, items: receipt.items.map(asPacksSold) },
			},
			userId,
		),
		typedSizes(),
	]);
	return withRememberedPackSizes(classified, sizes);
}

/**
 * A review as it opens.
 *
 * - A date that looks read with its year and day the wrong way round starts
 *   out swapped (`seedWithDateSwap`). Decided here, once, on one clock, and
 *   before the duplicate check, so that compares the date the form shows.
 * - One parked with "Later" reopens as it was left. No date swap rewrites it
 *   and no learned alias overrides it, apart from what has moved on since
 *   (`withParkedUpToDate`). The swap is still worked out from the read date, so
 *   it is asked about again while the draft is on the swapped day.
 */
export async function openReview(
	{ extracted: read, draft: parked }: PendingReceiptEntry,
	userId: string,
	typedSizes = () => getTypedPackSizesForUser(userId),
): Promise<OpenedReview> {
	const { seed, swap: dateSwap } = seedWithDateSwap(read);
	// The demo keeps its samples as written, whatever other accounts have
	// taught the shared aliases.
	const isDemo = isDemoUser({ id: userId });
	const [possibleDuplicate, extracted, draft] = await Promise.all([
		findPossibleDuplicateReceipt(
			userId,
			duplicateCriteria(parked ? toExtractedReceipt(parked) : seed),
		),
		parked || isDemo ? seed : withWhatWasLearned(seed, userId, typedSizes),
		parked && !isDemo ? withParkedUpToDate(parked, userId) : parked,
	]);
	return {
		extracted,
		parked: draft,
		dateSwap,
		possibleDuplicate: possibleDuplicate ?? null,
	};
}

/** Several at once, which read the sizes typed on earlier purchases only once. */
export async function openReviews<Entry extends PendingReceiptEntry>(
	entries: readonly Entry[],
	userId: string,
): Promise<{ entry: Entry; review: OpenedReview }[]> {
	let typedSizes: Promise<TypedPackSize[]> | undefined;
	const readOnce = () => {
		typedSizes ??= getTypedPackSizesForUser(userId);
		return typedSizes;
	};
	return Promise.all(
		entries.map(async (entry) => ({
			entry,
			review: await openReview(entry, userId, readOnce),
		})),
	);
}

/** The form's state when the review opens. */
export const openingDraft = ({
	extracted,
	parked,
}: OpenedReview): ReceiptDraft =>
	parked ? resumeReceiptDraft(parked) : createReceiptDraft(extracted);

/** What the questions are asked from (`review-questions.ts`). */
export const reviewFacts = ({
	extracted,
	dateSwap,
	possibleDuplicate,
}: OpenedReview): ReviewFacts => ({
	duplicate: possibleDuplicate,
	dateSwap,
	isPurchase: extracted.receipt.isPurchase,
});

/** The tickets of waiting receipts, as every page that shows one hangs it up. */
export async function openTickets(
	entries: readonly PendingReceiptEntry[],
	userId: string,
): Promise<ReviewTicket[]> {
	const opened = await openReviews(entries, userId);
	return reviewTickets(
		opened.map(({ entry, review }) => ({
			entry,
			draft: openingDraft(review),
			facts: reviewFacts(review),
		})),
	);
}
