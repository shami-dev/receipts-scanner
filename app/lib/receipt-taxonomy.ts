/**
 * Receipt taxonomy: the closed set of category IDs, the fixed subcategory list
 * under each, and the key that decides when two spellings of a subcategory are
 * the same one.
 *
 * The list is *closed*. Pass 2 answers from it (its structured output is an
 * enum of these names), the review screen offers only these names, and the
 * write boundary refuses anything else. It used to be open — Pass 2 could
 * propose a name and the review select grew with every name ever saved — but
 * a household's history is only comparable across months if its buckets hold
 * still, and subcategory names are part of stored ids, so a name that drifts
 * splits every total it touches.
 *
 * Names are plain English a non-native reader knows ("Fruit & Vegetables",
 * not "Produce"), in British spelling where the two differ.
 *
 * `subcategoryKey` is deliberately the *same* function that derives a
 * subcategory's primary key in `receipts.server.ts`, so resolving a name here
 * and colliding in the database cannot disagree.
 */

export const CATEGORY_IDS = [
	"BABY",
	"BAKERY",
	"BEVERAGES",
	"DAIRY",
	"DELI",
	"NUTRITION",
	"FROZEN",
	"MEAT_SEAFOOD",
	"PANTRY",
	"PRODUCE",
	"SNACKS",
	"OTHER",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

/**
 * Display names for categories (UI labels), in British English. This app tracks
 * food only — there is no Cleaning or Personal-care home for a non-food line;
 * review nudges those out instead (see `non-food-cue.tsx`), and one the user
 * keeps anyway lands in `OTHER`.
 */
export const CATEGORY_DISPLAY_NAMES: Record<CategoryId, string> = {
	BABY: "Baby Food",
	BAKERY: "Bakery",
	BEVERAGES: "Drinks",
	DAIRY: "Dairy & Eggs",
	DELI: "Prepared Foods",
	NUTRITION: "Nutrition",
	FROZEN: "Frozen",
	MEAT_SEAFOOD: "Meat & Fish",
	PANTRY: "Pantry",
	PRODUCE: "Fruit & Vegetables",
	SNACKS: "Snacks",
	OTHER: "Other",
};

/**
 * The fixed subcategory list, per category. `as const` rather than a plain
 * `readonly string[]` so that `SubcategoryName` below is the literal union,
 * and a misspelt name such as `NOT_FOOD_SUBCATEGORY`'s fails at compile time
 * instead of only when a line is saved.
 *
 * State of matter comes first: everything frozen files under `FROZEN`,
 * whatever it is, so there is no "Frozen Fish" here under `MEAT_SEAFOOD`.
 * Canned fish and seafood is `MEAT_SEAFOOD / Canned Fish & Seafood`; every
 * other canned or jarred item is `PANTRY / Cans & Jars`. The full set of
 * overlap rules lives in `openai.server.ts`'s `buildClassificationPrompt`.
 *
 * There is no "Uncategorized". Food with no home is `OTHER / Other Food`, a
 * non-food item is `OTHER / Not Food`, and an item nobody could place reaches
 * review with no subcategory at all — Save waits for the reviewer to pick one
 * (`validateDraft` in `receipt-draft.ts`), so "unknown" never reaches the
 * database.
 */
export const SUBCATEGORIES_BY_CATEGORY = {
	BABY: ["Baby Food", "Baby Formula", "Baby Cereals & Snacks"],
	BAKERY: [
		"Bread & Rolls",
		"Cakes & Pastries",
		"Cookies & Biscuits",
		"Wraps & Flatbreads",
	],
	BEVERAGES: [
		"Alcohol",
		"Coffee & Tea",
		"Energy & Sports Drinks",
		"Juice",
		"Soft Drinks",
		"Water",
	],
	DAIRY: [
		"Butter & Margarine",
		"Cheese",
		"Plant-Based Dairy",
		"Eggs",
		"Milk & Cream",
		"Chilled Desserts & Dough",
		"Yogurt",
	],
	DELI: ["Ready Meals", "Salads & Sides", "Hot Food", "Sliced Meats & Cheeses"],
	NUTRITION: [
		"Energy & Protein Bars",
		"Vitamins & Supplements",
		"Meal Replacements & Shakes",
		"Protein Powders",
	],
	FROZEN: [
		"Frozen Breakfast",
		"Ice Cream & Frozen Desserts",
		"Frozen Fruit & Vegetables",
		"Frozen Meals & Pizza",
		"Frozen Meat & Fish",
	],
	MEAT_SEAFOOD: [
		"Canned Fish & Seafood",
		"Fresh Beef, Pork & Lamb",
		"Fresh Poultry",
		"Fresh Fish & Seafood",
		"Plant-Based Meat",
		"Cured & Smoked Meat",
	],
	PANTRY: [
		"Baking Supplies",
		"Cans & Jars",
		"Cereal & Oats",
		"Sauces, Oils & Vinegar",
		"Rice, Pasta & Noodles",
		"World Foods",
		"Instant Meals",
		"Spices & Herbs",
		"Soups & Stock",
		"Spreads & Jams",
	],
	PRODUCE: [
		"Fresh Fruit",
		"Fresh Herbs",
		"Fresh Vegetables",
		"Salad Leaves",
		"Cut Fruit & Vegetables",
	],
	SNACKS: [
		"Chocolate & Sweets",
		"Crackers & Crispbreads",
		"Crisps & Popcorn",
		"Nuts & Dried Fruit",
		"Snack & Granola Bars",
	],
	OTHER: ["Other Food", "Not Food"],
} as const satisfies Record<CategoryId, readonly string[]>;

/** Every name in the canonical vocabulary, as a literal union. */
export type SubcategoryName =
	(typeof SUBCATEGORIES_BY_CATEGORY)[CategoryId][number];

/** Every subcategory name, across all categories — Pass 2's output enum. */
export const SUBCATEGORY_NAMES: readonly SubcategoryName[] =
	CATEGORY_IDS.flatMap((id) => SUBCATEGORIES_BY_CATEGORY[id]);

/**
 * Where a non-food item lives. The pair is the whole meaning of "not food":
 * `isNotFood` below is what the review screen and Pass 2's validation derive
 * `pantryRelevant` from, so the flag and the category cannot disagree.
 */
export const NOT_FOOD_SUBCATEGORY: SubcategoryName = "Not Food";

export function isNotFood(item: {
	category: string;
	subcategory: string;
}): boolean {
	return (
		item.category === "OTHER" &&
		subcategoryKey(item.subcategory) === subcategoryKey(NOT_FOOD_SUBCATEGORY)
	);
}

const CATEGORY_SET = new Set<string>(CATEGORY_IDS);

/**
 * Validates that a category ID is in the allowed taxonomy.
 */
export function isValidCategoryId(value: unknown): value is CategoryId {
	return typeof value === "string" && CATEGORY_SET.has(value);
}

/**
 * The identity of a subcategory name, stripped of everything that cannot carry
 * one: case, accents, and how the words are separated.
 *
 * Accents go because a name reaches this function from three places that spell
 * them differently — a model's output, a user's keyboard, and a legacy row —
 * and `Pêssego`/`Pessego` are not two subcategories. Punctuation and spacing
 * collapse to a single `-` for the same reason: `Ice Cream`, `ice-cream` and
 * `Ice  Cream` differ only in typing.
 *
 * The result doubles as the `subcategories` primary key suffix, so it is
 * URL- and id-safe by construction. Returns `""` for a value holding no
 * letters or digits at all, which callers treat as "no subcategory given"
 * rather than as a key.
 *
 * Note this is deliberately *not* fuzzy: `Snack` and `Snacks` key differently
 * and stay two subcategories. Collapsing those is entity-resolution layer 2,
 * which the roadmap defers until its added coverage has been measured — and a
 * false merge here is unrecoverable, since the losing name is never written
 * down.
 */
export function subcategoryKey(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.normalize("NFC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "");
}

/**
 * The `subcategories` row id for a category and an already-resolved
 * subcategory name — the same derivation `lineTaxonomy` uses at
 * write time (`receipts.server.ts`), duplicated here so the review screen can
 * look up a subcategory's own product types before anything is saved.
 *
 * `name` must already be resolved (`canonicalizeSubcategory`), not raw typed
 * text — that's what the write path keys on.
 */
export function subcategoryIdFor(categoryId: CategoryId, name: string): string {
	return `${categoryId}:${subcategoryKey(name)}`;
}

/** The `product_types` row id for a product type name under a subcategory. */
export function productTypeIdFor(subcategoryId: string, name: string): string {
	return `${subcategoryId}:${subcategoryKey(name)}`;
}

/** The list's own spelling for a category, indexed by key. Built once. */
const NAME_BY_KEY: Map<CategoryId, Map<string, SubcategoryName>> = new Map(
	CATEGORY_IDS.map((categoryId) => [
		categoryId,
		new Map(
			SUBCATEGORIES_BY_CATEGORY[categoryId].map(
				(name): [string, SubcategoryName] => [subcategoryKey(name), name],
			),
		),
	]),
);

/**
 * Resolve a subcategory name against a category's fixed list.
 *
 * A match returns the list's own spelling, so `salad leaves` and
 * `SALAD-LEAVES` both come back as `Salad Leaves` and only one of them can
 * ever reach the database. Anything else — blank, a name from another
 * category, a name that is on no list — returns `null`: the list is closed, so
 * there is nothing to keep, and the caller treats it as "no subcategory yet".
 */
export function canonicalizeSubcategory(
	categoryId: CategoryId,
	value: string,
): SubcategoryName | null {
	return NAME_BY_KEY.get(categoryId)?.get(subcategoryKey(value)) ?? null;
}

/**
 * Returns the subcategory names for a category (for the prompt and for the
 * review screen's select).
 */
export function getSubcategoriesForCategory(
	categoryId: CategoryId,
): readonly SubcategoryName[] {
	return SUBCATEGORIES_BY_CATEGORY[categoryId] ?? [];
}
