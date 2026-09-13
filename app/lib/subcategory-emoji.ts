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
 *
 * Taxonomy v3 widened the vocabulary from 11/~65 names to 12/62 without adding
 * any new glyphs (that's PR 3, once the right OpenMoji codes are vendored), so
 * several subcategories below approximate with whatever already-vendored glyph
 * is closest — more repeats than the previous vocabulary needed.
 */

import {
	CATEGORY_IDS,
	type CategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/** OpenMoji codepoint for each category, used when the subcategory has no glyph. */
export const CATEGORY_EMOJI: Record<CategoryId, string> = {
	BABY: "1F37C", // baby bottle
	BAKERY: "1F35E", // bread
	BEVERAGES: "1F964", // cup with straw
	DAIRY: "1F95B", // glass of milk
	DELI: "1F958", // shallow pan of food
	NUTRITION: "1F4AA", // flexed biceps
	FROZEN: "1F9CA", // ice
	MEAT_SEAFOOD: "1F969", // cut of meat
	PANTRY: "1F96B", // canned food
	PRODUCE: "1F966", // broccoli
	SNACKS: "1F36B", // chocolate bar
	OTHER: "1F6D2", // shopping trolley
};

/**
 * OpenMoji codepoint per canonical subcategory, keyed by `subcategoryKey`.
 * Comments name the glyph. Codes repeat where OpenMoji has no closer
 * match — acceptable for a ~20px decoration, and provisional pending PR 3's
 * proper glyph vendoring.
 */
export const SUBCATEGORY_EMOJI: Record<string, string> = {
	// Baby & Infant Food
	"baby-food-purees-pouches": "1F37C", // baby bottle
	"infant-formula": "1F37C", // baby bottle
	"infant-cereals-toddler-snacks": "1F963", // bowl with spoon

	// Bakery
	"breads-rolls-baguettes": "1F956", // baguette
	"cakes-pies-pastries": "1F370", // shortcake
	"cookies-biscuits-sweet-treats": "1F36A", // biscuit
	"tortillas-flatbreads": "1F35E", // bread

	// Beverages
	"alcoholic-beverages": "1F377", // wine glass
	"coffee-tea-infusions": "2615", // hot beverage
	"energy-sports-drinks": "1F37E", // bottle with popping cork
	"juices-nectars": "1F9C3", // beverage box
	"soft-drinks-mixers": "1F964", // cup with straw
	"water-hydration": "1F4A7", // droplet

	// Dairy & Refrigerated
	"butter-margarine": "1F9C8", // butter
	cheese: "1F9C0", // cheese wedge
	"dairy-alternatives-plant-based": "1F331", // seedling
	eggs: "1F95A", // egg
	"milk-cream": "1F95B", // glass of milk
	"refrigerated-doughs-desserts": "1F366", // soft ice cream
	"yogurt-cultured-dairy": "1F368", // ice cream

	// Deli & Prepared Foods
	"prepared-ready-meals": "1F958", // shallow pan of food
	"prepared-salads-sides": "1F96C", // leafy green
	"rotisserie-hot-bar": "1F357", // poultry leg
	"sliced-deli-meats-cheeses": "1F953", // bacon

	// Dietary & Sports Nutrition
	"energy-protein-bars": "1F36B", // chocolate bar
	"food-supplements-vitamins": "1F48A", // pill
	"meal-replacements-shakes": "1F964", // cup with straw
	"protein-powders": "1F4AA", // flexed biceps

	// Frozen Foods
	"frozen-breakfast": "1F963", // bowl with spoon
	"frozen-desserts-ice-cream": "1F368", // ice cream
	"frozen-fruits-vegetables": "1F966", // broccoli
	"frozen-meals-pizza": "1F958", // shallow pan of food
	"frozen-meat-poultry-seafood": "1F357", // poultry leg

	// Meat & Seafood
	"canned-fish-seafood": "1F96B", // canned food
	"fresh-beef-pork-veal-lamb": "1F969", // cut of meat
	"fresh-poultry": "1F357", // poultry leg
	"fresh-chilled-seafood": "1F41F", // fish
	"plant-based-meat-alternatives": "1F331", // seedling
	"processed-cured-smoked-meat-fish": "1F953", // bacon

	// Pantry
	"baking-supplies-flour-mixes": "1F9C1", // cupcake
	"beans-canned-jarred-goods": "1FAD8", // beans
	"breakfast-oats-cereal": "1F963", // bowl with spoon
	"condiments-sauces-dressings-oils": "1FAD2", // olive
	"grains-rice-pasta-noodles": "1F35D", // spaghetti
	"international-regional-foods": "1F35C", // steaming bowl
	"packaged-boxed-meals": "1F958", // shallow pan of food
	"seasonings-spices-herbs": "1F9C2", // salt
	"soups-broths": "1F372", // pot of food
	"spreads-jams-honey-syrups": "1F36F", // honey pot

	// Produce
	"fresh-fruit": "1F34E", // red apple
	"fresh-herbs": "1F96C", // leafy green
	"fresh-vegetables": "1F955", // carrot
	"packaged-salads-greens": "1F957", // green salad
	"prepared-fruit-vegetables": "1F347", // grapes

	// Snacks & Confectionery
	"chocolate-candy-sweets": "1F36B", // chocolate bar
	"crackers-crispbreads": "1F36A", // biscuit
	"crisps-chips-pretzels-popcorn": "1F968", // pretzel
	"nuts-seeds-dried-fruit": "1F95C", // peanuts
	"snack-granola-bars": "1F36C", // candy

	// Other
	"other-edible-products": "1F374", // fork and knife
	"not-food": "1F6D2", // shopping trolley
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
