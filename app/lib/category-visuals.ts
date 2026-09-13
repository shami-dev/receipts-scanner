import type { CategoryId } from "~/lib/receipt-taxonomy";

/**
 * How a category is drawn in "By category": which `--cat-*` custom property
 * carries its colour, and the short name under its column.
 *
 * This is the app's one deliberate exception to "identity never rides on hue"
 * (`docs/design-tokens.md`). The columns are ranked by spend, so any two
 * categories can end up side by side; the palette is searched to separate all
 * pairs, and the columns are labelled directly, so colour is a lookup key — the
 * one cue that holds still across periods while a category's rank moves. It is
 * confined to this file's consumers — nothing else in the app may spend hue on
 * identity.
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
 * The name under a column — at most seven characters, so it fits the narrowest
 * column `CategoryColumns` prints names in. The full `CATEGORY_DISPLAY_NAMES`
 * label is in the column's tooltip and in the phone list.
 */
export const CATEGORY_SHORT_NAMES: Record<CategoryId, string> = {
	BABY: "Baby",
	BAKERY: "Bakery",
	BEVERAGES: "Drinks",
	DAIRY: "Dairy",
	DELI: "Deli",
	NUTRITION: "Dietary",
	FROZEN: "Frozen",
	MEAT_SEAFOOD: "Meat",
	PANTRY: "Pantry",
	PRODUCE: "Produce",
	SNACKS: "Snacks",
	OTHER: "Other",
};

/**
 * The remainder column: the part of the period's receipt totals that no
 * categorised line accounts for, and the fallback colour for a stored category
 * id the taxonomy no longer knows. Deliberately outside `CATEGORY_COLOR_VAR` —
 * it is not a category, and it must not read as one.
 */
export const UNCATEGORISED = {
	id: "UNCATEGORISED",
	label: "Uncategorised",
	shortLabel: "Uncat.",
	colorVar: "--cat-uncategorised",
} as const;
