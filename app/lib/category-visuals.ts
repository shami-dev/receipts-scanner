import type { CategoryId } from "~/lib/receipt-taxonomy";

/**
 * How a category is drawn in "By category": which `--cat-*` custom property
 * carries its bar's colour. "Top subcategories" reads the same map for its own
 * rows' bars (keyed by each row's `swatchCategoryId`), so a subcategory's bar
 * is always its parent category's colour — Frozen's subcategories all draw in
 * `--cat-frozen`, the same fill Frozen's own bar in "By category" uses.
 *
 * This is the app's one deliberate exception to "identity never rides on hue"
 * (`docs/design-tokens.md`), now spent in exactly two places. The bars are
 * ranked by spend, so any two categories can end up adjacent; the palette is
 * searched to separate all pairs, and every row is labelled directly, so
 * colour is a lookup key — the one cue that holds still across periods while a
 * category's rank moves. Nothing else in the app may spend hue on identity.
 *
 * Only the token *name* lives here. The values are in `app/app.css`, in a
 * `:root` block and a night override, so a theme can restate them.
 */
export const CATEGORY_COLOR_VAR: Record<CategoryId, string> = {
	BABY: "--cat-baby",
	BAKERY: "--cat-bakery",
	BEVERAGES: "--cat-beverages",
	DAIRY: "--cat-dairy",
	DELI: "--cat-deli",
	NUTRITION: "--cat-nutrition",
	FROZEN: "--cat-frozen",
	MEAT_SEAFOOD: "--cat-meat-seafood",
	PANTRY: "--cat-pantry",
	PRODUCE: "--cat-produce",
	SNACKS: "--cat-snacks",
	OTHER: "--cat-other",
};

/**
 * The remainder row: the part of the period's receipt totals that no
 * categorised line accounts for, and the fallback colour for a stored category
 * id the taxonomy no longer knows. Deliberately outside `CATEGORY_COLOR_VAR` —
 * it is not a category, and it must not read as one.
 */
export const UNCATEGORISED = {
	id: "UNCATEGORISED",
	label: "Uncategorised",
	colorVar: "--cat-uncategorised",
} as const;
