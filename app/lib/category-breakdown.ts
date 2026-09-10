import type { DonutSlice } from "~/components/dashboard/category-donut";
import {
	CATEGORY_COLOR_VAR,
	DONUT_RING_ORDER,
	UNCATEGORISED,
} from "~/lib/category-visuals";
import {
	CATEGORY_DISPLAY_NAMES,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";

/** One category's spend in the period — the shape the aggregate query returns. */
export interface CategorySpendInput {
	categoryId: string;
	/** As stored. Only used for an id the taxonomy no longer knows. */
	categoryName: string;
	totalCents: number;
}

export interface CategoryBreakdown {
	/** Ring order — fixed, see `DONUT_RING_ORDER`. */
	slices: DonutSlice[];
	/** The centre figure, and the denominator every share is taken against. */
	totalCents: number;
	hasData: boolean;
}

/**
 * The "By category" donut's data: every category with spend in the period, plus
 * whatever of the receipt totals no categorised line accounts for.
 *
 * The ring has to sum to the number in its own middle, so that remainder is a
 * slice rather than a footnote — unscanned lines, discounts taken off the total
 * and cent-level rounding all live in it. It can only ever be a *positive*
 * remainder: line totals summing past the paid total (a receipt-level discount
 * spread across the lines) leaves nothing to show, and the centre falls back to
 * the line sum so the ring still adds up to what is printed in it.
 *
 * A category id the taxonomy no longer knows — a row written before a
 * vocabulary change — keeps its stored name and joins the uncategorised grey
 * rather than borrowing a live category's hue.
 */
export function buildCategoryBreakdown(
	rows: CategorySpendInput[],
	totalSpentCents: number,
): CategoryBreakdown {
	const byId = new Map(rows.map((row) => [row.categoryId, row]));
	const categorisedCents = rows.reduce((sum, row) => sum + row.totalCents, 0);

	const slices: DonutSlice[] = [];
	for (const id of DONUT_RING_ORDER) {
		const row = byId.get(id);
		if (row === undefined) continue;
		byId.delete(id);
		slices.push({
			id,
			label: CATEGORY_DISPLAY_NAMES[id],
			cents: row.totalCents,
			colorVar: CATEGORY_COLOR_VAR[id],
		});
	}
	// Whatever the ring order did not name: an id off the current vocabulary,
	// or — if `DONUT_RING_ORDER` ever drifts from the taxonomy — a live one.
	// The drift case is a bug, but `category-visuals.test.ts` already fails on
	// it at CI time, so this path degrades (one grey slice, the ring still adds
	// up) rather than throwing and taking the whole dashboard loader with it.
	for (const row of byId.values()) {
		slices.push({
			id: row.categoryId,
			label: isValidCategoryId(row.categoryId)
				? CATEGORY_DISPLAY_NAMES[row.categoryId]
				: row.categoryName,
			cents: row.totalCents,
			colorVar: UNCATEGORISED.colorVar,
			hatched: true,
		});
	}

	const remainderCents = totalSpentCents - categorisedCents;
	if (remainderCents > 0) {
		slices.push({
			id: UNCATEGORISED.id,
			label: UNCATEGORISED.label,
			cents: remainderCents,
			colorVar: UNCATEGORISED.colorVar,
			hatched: true,
		});
	}

	return {
		slices,
		totalCents: Math.max(totalSpentCents, categorisedCents),
		hasData: categorisedCents > 0 || totalSpentCents > 0,
	};
}
