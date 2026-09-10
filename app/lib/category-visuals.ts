import type { CategoryId } from "~/lib/receipt-taxonomy";

/**
 * How a category is drawn: which `--cat-*` custom property carries its colour,
 * and where it sits on the donut's ring.
 *
 * This is the app's one deliberate exception to "identity never rides on hue"
 * (`docs/design-tokens.md`): eleven categories in one part-to-whole mark cannot
 * be told apart by anything else, so the `--cat-*` palette exists and is
 * validated as a categorical palette. It is confined to this file's consumers —
 * nothing else in the app may spend hue on identity.
 *
 * Only the token *name* lives here. The values are in `app/app.css`, in a
 * `:root` block and a night override, so a theme can restate them.
 */
export const CATEGORY_COLOR_VAR: Record<CategoryId, string> = {
	FRUIT_VEG: "--cat-fruit-veg",
	MEAT: "--cat-meat",
	FISH: "--cat-fish",
	DAIRY: "--cat-dairy",
	BAKERY: "--cat-bakery",
	GRAINS: "--cat-grains",
	PANTRY: "--cat-pantry",
	FROZEN: "--cat-frozen",
	SNACKS: "--cat-snacks",
	DRINKS: "--cat-drinks",
	OTHER: "--cat-other",
};

/**
 * The grey slice: the part of the period's receipt totals that no categorised
 * line accounts for, and the fallback for a stored category id the taxonomy no
 * longer knows. Deliberately outside `CATEGORY_COLOR_VAR` — it is not a
 * category, and it must not read as one.
 */
export const UNCATEGORISED = {
	id: "UNCATEGORISED",
	label: "Uncategorised",
	colorVar: "--cat-uncategorised",
} as const;

/**
 * The fixed order slices are drawn around the ring in — **not** taxonomy order
 * and **not** spend order.
 *
 * Two things follow from fixing it. A category keeps its place from one period
 * to the next, so the ring's shape is comparable across periods rather than
 * re-shuffling whenever the ranking moves; and, because the donut is an
 * adjacent-pairs form (a 2px gap means only neighbours ever touch), the pairs
 * the palette had to separate are *known in advance* instead of being whatever
 * this month's data happens to put side by side.
 *
 * The order is not a judgement call: it came out of the same search that picked
 * the colours, maximising the worst neighbour separation under simulated
 * protanopia and deuteranopia. Taxonomy order is what it is *not*, on purpose —
 * that would seat Dairy, Bakery, Grains and Pantry, the four warm hues, in a
 * row. Re-run the search in
 * `docs/design-tokens.md` § "Category palette" before changing either.
 */
export const DONUT_RING_ORDER: CategoryId[] = [
	"DRINKS",
	"BAKERY",
	"FISH",
	"DAIRY",
	"FROZEN",
	"GRAINS",
	"OTHER",
	"FRUIT_VEG",
	"SNACKS",
	"PANTRY",
	"MEAT",
];
