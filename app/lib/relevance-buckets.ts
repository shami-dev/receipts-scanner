/**
 * "Groceries vs the rest" — the dashboard's one multi-series mark.
 *
 * The spend breakdown answers *where did my money go* by category. This answers
 * a different question: *how much of my spend is actually groceries* — food and
 * drink a household takes home — versus eating out, household consumables, and
 * everything else. It reads the two relevance facts the review flow already
 * captures (`receipts.pantryRelevant`, `receiptItems.pantryRelevant`) plus the
 * receipt's kind and the line's category, and folds them into four buckets.
 *
 * Every receipt total lands in the buckets, so the four sum back to "Total
 * spent" — the dashboard's reconciliation rule — save for the small overshoot
 * the spend breakdown already carries (see `splitByRelevance`).
 */

import { type ReceiptKind, toReceiptKind } from "~/lib/receipt-relevance";
import type { CategoryId } from "~/lib/receipt-taxonomy";

/** In relevance order: Groceries first, each next bucket further from it. The
 *  `StackedBar` ramp (`--spend-1..4`) is ordinal, so order carries meaning. */
export const RELEVANCE_BUCKETS = [
	"groceries",
	"food-service",
	"household",
	"other",
] as const;

export type RelevanceBucket = (typeof RELEVANCE_BUCKETS)[number];

export const RELEVANCE_BUCKET_LABELS: Record<RelevanceBucket, string> = {
	groceries: "Groceries",
	"food-service": "Food service",
	household: "Household",
	other: "Other",
};

/**
 * Categories whose spend is a household consumable rather than food or drink —
 * cleaning supplies, toiletries, pharmacy. The design gathers these into
 * "Household" instead of "Groceries".
 */
const HOUSEHOLD_CATEGORY_IDS = new Set<CategoryId>(["CLEANING", "PERSONAL"]);

/**
 * The bucket a whole receipt lands in when the user marked it *not* grocery
 * relevant at review. The line items are not consulted — the user's call is
 * that none of this receipt is groceries.
 */
export function nonGroceryReceiptBucket(kind: ReceiptKind): RelevanceBucket {
	switch (kind) {
		case "food-service":
		case "confectionery":
			return "food-service";
		case "personal-care":
			return "household";
		default:
			// transport, department-store, variety, grocery, other
			return "other";
	}
}

/**
 * The bucket a single line lands in, inside a receipt the user *did* keep in
 * the grocery insights. A line the user unmarked is a non-food extra bought on
 * a grocery run; a cleaning or personal-care line is "Household"; everything
 * else is "Groceries".
 */
export function groceryLineBucket(
	linePantryRelevant: boolean,
	categoryId: string | null,
): RelevanceBucket {
	if (!linePantryRelevant) return "other";
	if (
		categoryId !== null &&
		HOUSEHOLD_CATEGORY_IDS.has(categoryId as CategoryId)
	)
		return "household";
	return "groceries";
}

export interface RelevanceReceipt {
	id: string;
	pantryRelevant: boolean;
	receiptKind: string | null;
	totalPaidCents: number;
}

export interface RelevanceLine {
	receiptId: string;
	pantryRelevant: boolean;
	categoryId: string | null;
	/** Line-item spend already summed for this (receipt, pantryRelevant,
	 *  category) group. */
	totalCents: number;
}

function emptyTotals(): Record<RelevanceBucket, number> {
	return { groceries: 0, "food-service": 0, household: 0, other: 0 };
}

/**
 * Splits a period's receipts into the four relevance buckets.
 *
 * A receipt the user excluded from the grocery insights is bucketed whole, by
 * its kind. A receipt the user kept is bucketed line by line, and the spend its
 * line items do not account for (the receipt total minus the sum of its lines)
 * stays with it as groceries — it is, after all, a receipt the user kept.
 *
 * That grocery remainder is clamped at zero, exactly as the spend breakdown's
 * own "uncategorised" figure is (`loadDrilldown` in `app/routes/dashboard.tsx`).
 * So for the ~1-in-7 receipt whose stored lines overshoot its paid total, the
 * buckets sum slightly *above* the period total rather than exactly to it —
 * the same small discrepancy the breakdown already carries, and the reason the
 * legend shows each bucket as a share of the period total rather than of their
 * own sum.
 */
export function splitByRelevance(
	receipts: RelevanceReceipt[],
	lines: RelevanceLine[],
): Record<RelevanceBucket, number> {
	const totals = emptyTotals();

	const linesByReceipt = new Map<string, RelevanceLine[]>();
	for (const line of lines) {
		const group = linesByReceipt.get(line.receiptId);
		if (group) group.push(line);
		else linesByReceipt.set(line.receiptId, [line]);
	}

	for (const receipt of receipts) {
		if (!receipt.pantryRelevant) {
			totals[nonGroceryReceiptBucket(toReceiptKind(receipt.receiptKind))] +=
				receipt.totalPaidCents;
			continue;
		}

		let attributed = 0;
		for (const line of linesByReceipt.get(receipt.id) ?? []) {
			totals[groceryLineBucket(line.pantryRelevant, line.categoryId)] +=
				line.totalCents;
			attributed += line.totalCents;
		}
		totals.groceries += Math.max(0, receipt.totalPaidCents - attributed);
	}

	return totals;
}
