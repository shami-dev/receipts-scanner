/**
 * What the review page asks about a receipt before it is saved, and what the
 * To review list counts as "to check". Both read it from here, so a ticket and
 * the receipt behind it always say the same number.
 *
 * None of these holds Save back except a date that can't be stored: the photo
 * is the judge, and the person looking at it may well know better.
 */

import type { ReceiptDraft } from "~/lib/receipt-draft";
import { firstProblem, isToCheck } from "~/lib/receipt-draft-validation";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	type DateSwap,
	onSameDay,
	type TransactionYearCheck,
} from "~/lib/review-date-plausibility";
import { reconcileDraft } from "~/lib/review-reconciliation";

/** The saved receipt this one looks like a second copy of. */
export interface SavedTwin {
	id: string;
	transactionDate: Date;
}

/** What is known about a receipt beside its draft. */
export interface ReviewFacts {
	duplicate: SavedTwin | null;
	/** The date it was read with, when the form started on the swapped one. */
	dateSwap: DateSwap | null;
	/** The scan's own suspicion that this isn't a receipt for a purchase. */
	isPurchase: boolean | undefined;
}

export type ReceiptQuestion = {
	/**
	 * What an answer is remembered by. It carries what the question was about,
	 * so an edit that raises a new one asks again.
	 */
	key: string;
} & (
	| { kind: "duplicate"; twin: SavedTwin }
	| { kind: "not-a-purchase" }
	| { kind: "no-food" }
	/** The form shows the likelier date; `read` is null when it can't be saved. */
	| { kind: "date-swapped"; read: string | null }
	| {
			kind: "date";
			suggestion: string | null;
			/** Set when the date can't be saved, with the years that can. */
			refused: TransactionYearCheck | null;
	  }
	| {
			kind: "total";
			/** Positive: the items are short of the total. Negative: over it. */
			gapCents: number;
			/** The one item that costs exactly what is too much. */
			suspectId: number | null;
	  }
);

function dateQuestion(
	{ transactionDate }: ReceiptDraft,
	{ dateSwap }: ReviewFacts,
): ReceiptQuestion | null {
	const years = checkTransactionYear(transactionDate);
	const { plausible, suggestion } =
		checkTransactionDatePlausibility(transactionDate);
	if (!years.inRange || !plausible) {
		return {
			key: `date:${transactionDate}`,
			kind: "date",
			suggestion,
			refused: years.inRange ? null : years,
		};
	}
	if (dateSwap && onSameDay(transactionDate, dateSwap.suggested)) {
		return {
			key: `date:${transactionDate}`,
			kind: "date-swapped",
			read: checkTransactionYear(dateSwap.read).inRange ? dateSwap.read : null,
		};
	}
	return null;
}

function totalQuestion(draft: ReceiptDraft): ReceiptQuestion | null {
	const { matches, gapCents } = reconcileDraft(draft);
	// A blank total reads as 0, which is no gap to ask about yet.
	if (matches || draft.totalPaidInput.trim() === "") return null;
	const suspects = draft.items.filter(
		({ item }) => gapCents < 0 && item.totalPriceCents === -gapCents,
	);
	return {
		// With the items' ids, which are never used again: taking one out and
		// adding another that lands on the same gap is a new question.
		key: `total:${gapCents}:${draft.items.map(({ id }) => id).join()}`,
		kind: "total",
		gapCents,
		suspectId: suspects.length === 1 ? suspects[0].id : null,
	};
}

/** Every question about the receipt as a whole, in the order they are asked. */
export function receiptQuestions(
	draft: ReceiptDraft,
	facts: ReviewFacts,
	answered: ReadonlySet<string> = new Set(),
): ReceiptQuestion[] {
	const { duplicate, isPurchase } = facts;
	const { items } = draft;
	const asked: (ReceiptQuestion | null)[] = [
		duplicate && {
			key: `duplicate:${duplicate.id}`,
			kind: "duplicate",
			twin: duplicate,
		},
		// `=== false`: a receipt scanned before this was asked has no value.
		isPurchase === false ? { key: "purchase", kind: "not-a-purchase" } : null,
		items.length > 0 && items.every(({ item }) => item.pantryRelevant === false)
			? { key: "food", kind: "no-food" }
			: null,
		dateQuestion(draft, facts),
		totalQuestion(draft),
	];
	return asked.filter(
		(question): question is ReceiptQuestion =>
			question !== null && (isRefused(question) || !answered.has(question.key)),
	);
}

/** Whether it stands in the way of Save, so there is no waving it through. */
export function isRefused(question: ReceiptQuestion): boolean {
	return question.kind === "date" && question.refused !== null;
}

/** How a receipt stands before anyone has looked at it. */
export interface ReviewState {
	/** Questions about the receipt and its items together. */
	toCheck: number;
	/** The questions about the receipt as a whole. */
	questions: ReceiptQuestion[];
	/** Nothing to check, and nothing Save would turn away. */
	isReady: boolean;
}

export function reviewState(
	draft: ReceiptDraft,
	facts: ReviewFacts,
): ReviewState {
	const questions = receiptQuestions(draft, facts);
	const toCheck = questions.length + draft.items.filter(isToCheck).length;
	return {
		toCheck,
		questions,
		isReady: toCheck === 0 && firstProblem(draft) === null,
	};
}
