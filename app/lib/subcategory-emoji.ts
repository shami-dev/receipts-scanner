/**
 * The decorative food glyph for a subcategory.
 *
 * Each canonical subcategory in `receipt-taxonomy.ts` maps to one OpenMoji
 * codepoint; the matching colour SVG is vendored at
 * `public/openmoji/<CODE>.svg` (CC BY-SA 4.0 — see `NOTICE`). The image is
 * decoration only: it never carries meaning the row's text doesn't already,
 * so a miss falls back to the category's glyph and then to nothing.
 *
 * The map is keyed by {@link subcategoryKey}, the same identity the taxonomy
 * and the database use, so a re-cased or re-spaced name ("Ice Cream" vs
 * "ice-cream") still resolves. `Uncategorized` is deliberately absent — a line
 * with no real subcategory should show its category glyph, not a distinct
 * "uncategorised" picture.
 *
 * An off-vocabulary proposal (Pass 2 can suggest a name outside the canonical
 * set) has no glyph. When a `categoryId` is given, {@link subcategoryEmojiCode}
 * only trusts a subcategory match that is canonical *under that category*, so a
 * `DAIRY` line proposing "Water" gets the `DAIRY` glyph, not the drink one —
 * the flat map alone would collide those. Without a `categoryId` the raw map
 * lookup is used as-is.
 */

import {
	CATEGORY_IDS,
	type CategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/** OpenMoji codepoint for each category, used when the subcategory has no glyph. */
export const CATEGORY_EMOJI: Record<CategoryId, string> = {
	FRUIT_VEG: "1F966", // broccoli
	MEAT: "1F969", // cut of meat
	FISH: "1F41F", // fish
	DAIRY: "1F95B", // glass of milk
	BAKERY: "1F35E", // bread
	GRAINS: "1F35A", // cooked rice
	PANTRY: "1F96B", // canned food
	FROZEN: "1F9CA", // ice
	SNACKS: "1F36B", // chocolate bar
	DRINKS: "1F964", // cup with straw
	OTHER: "1F6D2", // shopping trolley
};

/**
 * OpenMoji codepoint per canonical subcategory, keyed by `subcategoryKey`.
 * Comments name the glyph. Some codes repeat where OpenMoji has no closer
 * match (e.g. baby food / infant formula both use the baby-bottle glyph) —
 * acceptable for a ~20px decoration.
 */
export const SUBCATEGORY_EMOJI: Record<string, string> = {
	// Fruit & Vegetables
	fruit: "1F34E", // red apple
	vegetables: "1F955", // carrot
	"salads-fresh-herbs": "1F96C", // leafy green
	"prepared-fruit-vegetables": "1F957", // green salad
	"dried-fruit": "1F347", // grapes

	// Meat & Poultry
	chicken: "1F357", // poultry leg
	turkey: "1F983", // turkey
	beef: "1F969", // cut of meat
	veal: "1F404", // cow
	"lamb-mutton": "1F411", // ewe
	"other-meat": "1F356", // meat on bone
	"processed-meat": "1F953", // bacon

	// Fish & Seafood
	"fresh-fish": "1F41F", // fish
	"smoked-cured-fish": "1F363", // sushi
	"canned-fish": "1F96B", // canned food
	"shellfish-seafood": "1F990", // shrimp
	"prepared-fish-seafood": "1F364", // fried shrimp

	// Dairy & Eggs
	milk: "1F95B", // glass of milk
	yogurt: "1F368", // ice cream
	cheese: "1F9C0", // cheese wedge
	"butter-margarine": "1F9C8", // butter
	cream: "1F366", // soft ice cream
	eggs: "1F95A", // egg
	"dairy-alternatives": "1F331", // seedling

	// Bakery
	bread: "1F35E", // bread
	"rolls-baguettes": "1F956", // baguette
	"cakes-pastries": "1F370", // shortcake
	biscuits: "1F36A", // biscuit
	"other-bakery": "1F950", // croissant

	// Grains, Pasta & Cereals
	rice: "1F35A", // cooked rice
	pasta: "1F35D", // spaghetti
	noodles: "1F35C", // steaming bowl
	"oats-breakfast-cereals": "1F963", // bowl with spoon
	"flour-baking": "1F9C1", // cupcake
	"grains-seeds": "1F33E", // sheaf of rice

	// Pantry & Cooking
	"canned-jarred-foods": "1F96B", // canned food
	"beans-legumes": "1FAD8", // beans
	"sauces-condiments": "1FAD9", // jar
	"oils-vinegars": "1FAD2", // olive
	"spices-seasonings": "1F9C2", // salt
	"soup-broth": "1F372", // pot of food
	spreads: "1F36F", // honey pot

	// Frozen Foods
	"frozen-vegetables": "1F966", // broccoli
	"frozen-fruit": "1F347", // grapes
	"frozen-meat-poultry": "1F357", // poultry leg
	"frozen-fish-seafood": "1F41F", // fish
	"frozen-meals": "1F958", // shallow pan of food
	"ice-cream-frozen-desserts": "1F368", // ice cream

	// Snacks & Sweets
	chocolate: "1F36B", // chocolate bar
	"sweets-candy": "1F36C", // candy
	"crisps-savoury-snacks": "1F35F", // fried potatoes
	"nuts-seeds": "1F95C", // peanuts
	"snack-bars": "1F36B", // chocolate bar
	popcorn: "1F37F", // popcorn
	"other-snacks": "1F968", // pretzel

	// Drinks
	water: "1F4A7", // droplet
	coffee: "2615", // hot beverage
	"tea-infusions": "1F375", // teacup without handle
	juice: "1F9C3", // beverage box
	"soft-drinks": "1F964", // cup with straw
	"energy-sports-drinks": "1F37E", // bottle with popping cork
	"other-drinks": "1F377", // wine glass

	// Other
	"baby-food": "1F37C", // baby bottle
	"infant-formula": "1F37C", // baby bottle
	"dietary-sports-nutrition": "1F4AA", // flexed biceps
	"plant-based-foods": "1F331", // seedling
	"ready-meals": "1F371", // bento box
	"food-supplements": "1F48A", // pill
	"other-edible-products": "1F374", // fork and knife
};

/** Canonical subcategory keys under each category — the guard against a
 *  proposal borrowing another category's glyph via a key collision. */
const KEYS_BY_CATEGORY = new Map<CategoryId, ReadonlySet<string>>(
	CATEGORY_IDS.map((id) => [
		id,
		new Set(SUBCATEGORIES_BY_CATEGORY[id].map((name) => subcategoryKey(name))),
	]),
);

/**
 * The OpenMoji codepoint to show for a line: its subcategory's glyph, else the
 * category's, else `null` (render nothing).
 *
 * `categoryId` is optional. When given, a subcategory glyph is only used if the
 * name keys to something canonical under *that* category — otherwise an
 * off-vocabulary proposal whose key happens to match another category's
 * subcategory ("Water" on a `DAIRY` line) would wear the wrong picture. Without
 * a `categoryId` the map lookup stands on its own.
 */
export function subcategoryEmojiCode(
	subcategory: string | null | undefined,
	categoryId?: CategoryId | null,
): string | null {
	if (subcategory) {
		const key = subcategoryKey(subcategory);
		const code = SUBCATEGORY_EMOJI[key];
		if (code && (!categoryId || KEYS_BY_CATEGORY.get(categoryId)?.has(key))) {
			return code;
		}
	}
	if (categoryId) return CATEGORY_EMOJI[categoryId] ?? null;
	return null;
}

/** The public URL of a vendored OpenMoji SVG, by codepoint. */
export function openmojiUrl(code: string): string {
	return `/openmoji/${code}.svg`;
}

/** Canonical subcategories that carry no dedicated glyph on purpose. */
export const SUBCATEGORIES_WITHOUT_EMOJI = new Set<string>(["uncategorized"]);

/**
 * Every canonical subcategory key, for the test that keeps this map in step
 * with the taxonomy.
 */
export const CANONICAL_SUBCATEGORY_KEYS: readonly string[] = Array.from(
	new Set(
		Object.values(SUBCATEGORIES_BY_CATEGORY)
			.flat()
			.map((name) => subcategoryKey(name)),
	),
);
