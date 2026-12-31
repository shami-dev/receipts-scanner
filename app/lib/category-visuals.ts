import type { CategoryId } from "~/lib/receipt-taxonomy";

/**
 * How a category is drawn in the public page's picture: which `--cat-*` custom
 * property carries its colour. Signed-in pages use the food groups instead
 * (`FOOD_GROUP_COLOR` in `foods.ts`).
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
