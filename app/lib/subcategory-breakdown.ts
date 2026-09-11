import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";

/** One subcategory's spend in the period — the aggregate query's shape. */
export interface SubcategorySpendInput {
	categoryId: string;
	/** As stored. Only used for an id the taxonomy no longer knows. */
	categoryName: string;
	subcategoryId: string;
	subcategoryName: string;
	totalCents: number;
}

export interface SubcategoryRow {
	id: string;
	name: string;
	categoryId: string;
	categoryLabel: string;
	/**
	 * The category the decorative glyph should fall back to, or `null` for a
	 * stored id the taxonomy no longer knows — `SubcategoryImage` then has only
	 * the subcategory name to go on and may well render nothing, which is the
	 * right outcome for a row we can no longer place.
	 */
	glyphCategoryId: CategoryId | null;
	totalCents: number;
	/** Share of the period's total spend, 0–100. */
	sharePercent: number;
}

export interface CategoryFilterOption {
	id: string;
	label: string;
}

export interface SubcategoryBreakdown {
	/** Ranked by spend, descending. */
	rows: SubcategoryRow[];
	/** The categories present in `rows`, for the panel's filter. */
	categories: CategoryFilterOption[];
	hasData: boolean;
}

/**
 * The "By subcategory" panel's data: every subcategory with spend in the
 * period, ranked, each tagged with its parent category.
 *
 * `totalSpentCents` is *By category's* denominator, not the sum of these rows,
 * so a share here means the same thing as a share there — and the two panels
 * cannot disagree about how big a part of the period something is. The rows
 * therefore do not add up to 100%: what no categorised line accounts for is
 * By category's uncategorised column, and it has no subcategory to sit under.
 *
 * A category id the taxonomy no longer knows keeps its stored name for the tag
 * and loses its glyph, rather than borrowing a live category's.
 */
export function buildSubcategoryBreakdown(
	inputs: SubcategorySpendInput[],
	totalSpentCents: number,
): SubcategoryBreakdown {
	const share = (cents: number) =>
		totalSpentCents > 0 ? (cents / totalSpentCents) * 100 : 0;

	const rows: SubcategoryRow[] = inputs
		.filter((input) => input.totalCents > 0)
		.map((input) => {
			// Narrowed inline rather than through a boolean: `isValidCategoryId`
			// is a type guard, and only the expression form carries that through
			// to `CATEGORY_DISPLAY_NAMES`.
			const known = isValidCategoryId(input.categoryId)
				? input.categoryId
				: null;
			return {
				id: input.subcategoryId,
				name: input.subcategoryName,
				categoryId: input.categoryId,
				categoryLabel:
					known === null ? input.categoryName : CATEGORY_DISPLAY_NAMES[known],
				glyphCategoryId: known,
				totalCents: input.totalCents,
				sharePercent: share(input.totalCents),
			};
		})
		// Name breaks the tie so the order is stable across periods and across
		// SQLite's own row order, which the aggregate does not fix.
		.sort(
			(a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name),
		);

	// Ranked by their own spend rather than alphabetically: the filter sits
	// under a legend the reader has just read top-down, and the category they
	// want to scope to is usually one of the ones that sent them here.
	const spendByCategory = new Map<string, number>();
	const labelByCategory = new Map<string, string>();
	for (const row of rows) {
		spendByCategory.set(
			row.categoryId,
			(spendByCategory.get(row.categoryId) ?? 0) + row.totalCents,
		);
		labelByCategory.set(row.categoryId, row.categoryLabel);
	}
	const categories: CategoryFilterOption[] = [...spendByCategory.entries()]
		.sort(([, a], [, b]) => b - a)
		.map(([id]) => ({ id, label: labelByCategory.get(id) ?? id }));

	return { rows, categories, hasData: rows.length > 0 };
}
