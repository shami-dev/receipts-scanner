import {
	CATEGORY_COLOR_VAR,
	CATEGORY_SHORT_NAMES,
	UNCATEGORISED,
} from "~/lib/category-visuals";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";

/** One category's spend in the period — the shape the aggregate query returns. */
export interface CategorySpendInput {
	categoryId: string;
	/** As stored. Only used for an id the taxonomy no longer knows. */
	categoryName: string;
	totalCents: number;
}

/** One column of the "By category" chart, and one row of its phone list. */
export interface CategoryBar {
	id: string;
	/** The full name — the tooltip and the phone list. */
	label: string;
	/** At most seven characters, under the column. */
	shortLabel: string;
	/**
	 * Picks the column's food glyph. `null` for the remainder and for an id the
	 * taxonomy no longer knows, neither of which has one.
	 */
	categoryId: CategoryId | null;
	cents: number;
	/** A `--cat-*` custom-property name from `category-visuals.ts`. */
	colorVar: string;
	/**
	 * Draw as a 45° hatch in `colorVar` rather than a solid fill: the remainder
	 * and an off-vocabulary id, which are not categories and wear the grey.
	 */
	hatched: boolean;
	/** 0–100, of the sum of every bar. */
	sharePercent: number;
	/**
	 * 0–1 of the largest bar. There is no y-axis — every column prints its own
	 * share — so the tallest bar is the chart's ceiling.
	 */
	heightFraction: number;
}

export interface CategoryBreakdown {
	/** Largest first; the uncategorised remainder, when there is one, last. */
	bars: CategoryBar[];
	/** The page's "total spent", and what `bars` sum to. */
	totalCents: number;
	hasData: boolean;
}

type UnscaledBar = Omit<CategoryBar, "sharePercent" | "heightFraction">;

/**
 * The "By category" data: every category with spend in the period, ranked by
 * spend, plus whatever of the receipt totals no categorised line accounts for.
 *
 * The bars have to sum to the page's total, so that remainder is a column
 * rather than a footnote — unscanned lines, discounts taken off the total and
 * cent-level rounding all live in it. It always comes last, whatever its size:
 * it is not a category, so it is not ranked among them. It can only ever be a
 * *positive* remainder: line totals summing past the paid total (a
 * receipt-level discount spread across the lines) leaves nothing to show, and
 * the total falls back to the line sum so the bars still add up to it.
 *
 * Ties rank by label, so two equal categories keep one order across renders.
 * A category id the taxonomy no longer knows — a row written before a
 * vocabulary change — keeps its stored name, is ranked in by its spend, and
 * wears the hatched grey rather than a live category's hue.
 */
export function buildCategoryBreakdown(
	rows: CategorySpendInput[],
	totalSpentCents: number,
): CategoryBreakdown {
	// Only rows with spend to draw. A category that nets to zero or below — a
	// deposit refund booked under Drinks outweighing the drinks — has no bar, so
	// it must not count here either: left in, it would shrink this sum, grow the
	// remainder by as much, and the bars would add up to more than the total.
	const drawable = rows.filter((row) => row.totalCents > 0);
	const categorisedCents = drawable.reduce(
		(sum, row) => sum + row.totalCents,
		0,
	);

	const unscaled: UnscaledBar[] = drawable
		.map((row): UnscaledBar => {
			const id = row.categoryId;
			if (isValidCategoryId(id)) {
				return {
					id,
					label: CATEGORY_DISPLAY_NAMES[id],
					shortLabel: CATEGORY_SHORT_NAMES[id],
					categoryId: id,
					cents: row.totalCents,
					colorVar: CATEGORY_COLOR_VAR[id],
					hatched: false,
				};
			}
			return {
				id,
				label: row.categoryName,
				shortLabel: row.categoryName,
				categoryId: null,
				cents: row.totalCents,
				colorVar: UNCATEGORISED.colorVar,
				hatched: true,
			};
		})
		.sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label, "en"));

	const remainderCents = totalSpentCents - categorisedCents;
	if (remainderCents > 0) {
		unscaled.push({
			id: UNCATEGORISED.id,
			label: UNCATEGORISED.label,
			shortLabel: UNCATEGORISED.shortLabel,
			categoryId: null,
			cents: remainderCents,
			colorVar: UNCATEGORISED.colorVar,
			hatched: true,
		});
	}

	// The categorised bars plus a non-negative remainder come to exactly this,
	// so a share of the total is a share of the bars: the labels add up, and so
	// does the figure the header prints.
	const totalCents = Math.max(totalSpentCents, categorisedCents);
	const maxCents = unscaled.reduce((max, bar) => Math.max(max, bar.cents), 0);

	return {
		bars: unscaled.map((bar) => ({
			...bar,
			sharePercent: totalCents > 0 ? (bar.cents / totalCents) * 100 : 0,
			heightFraction: maxCents > 0 ? bar.cents / maxCents : 0,
		})),
		totalCents,
		hasData: categorisedCents > 0 || totalSpentCents > 0,
	};
}

/**
 * A share as printed over its column: whole percent, so twelve labels fit
 * twelve narrow columns. A share that would round to 0 or 100 without being
 * either reads `<1%` or `>99%` — a real bar labelled "0%" claims it is not
 * there, and a leader labelled "100%" claims the rest are not.
 */
export function formatShareLabel(percent: number): string {
	if (percent > 0 && percent < 1) return "<1%";
	if (percent > 99 && percent < 100) return ">99%";
	return `${Math.round(percent)}%`;
}
