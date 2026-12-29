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
 * What lives where is the product list's to say (`product-list.ts`), which
 * holds every product under one of these.
 *
 * There is no "Uncategorized". Food with no home is `OTHER / Other Food`, a
 * non-food item is `OTHER / Not Food`, and an item nobody could place reaches
 * review with no subcategory at all — Save waits for the reviewer to pick one
 * (`validateDraft` in `receipt-draft-validation.ts`), so "unknown" never reaches the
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
		"Water",
		"Juice",
		"Soft Drinks",
		"Energy & Sports Drinks",
		"Coffee & Tea",
		"Alcohol",
	],
	DAIRY: [
		"Milk & Cream",
		"Yogurt",
		"Cheese",
		"Eggs",
		"Butter & Margarine",
		"Plant-Based Dairy",
		"Chilled Desserts & Dough",
	],
	DELI: ["Ready Meals", "Salads & Sides", "Hot Food", "Sliced Meats & Cheeses"],
	NUTRITION: [
		"Energy & Protein Bars",
		"Protein Powders",
		"Meal Replacements & Shakes",
		"Vitamins & Supplements",
	],
	FROZEN: [
		"Frozen Fruit & Vegetables",
		"Frozen Meat & Fish",
		"Frozen Meals & Pizza",
		"Frozen Bread & Pastry",
		"Ice Cream & Frozen Desserts",
	],
	MEAT_SEAFOOD: [
		"Fresh Meat",
		"Fresh Poultry",
		"Fresh Fish & Seafood",
		"Smoked & Salted Fish",
		"Canned Fish & Seafood",
		"Cured & Smoked Meat",
		"Plant-Based Meat",
	],
	PANTRY: [
		"Rice, Pasta & Grains",
		"Dried Beans & Vegetables",
		"Cans & Jars",
		"Sauces, Oils & Vinegar",
		"Baking Supplies",
		"Cereal & Oats",
		"Spreads & Jams",
		"Soups & Stock",
		"Instant Meals",
		"Spices & Herbs",
	],
	PRODUCE: [
		"Fresh Fruit",
		"Fresh Vegetables",
		"Fresh Herbs",
		"Salad Leaves",
		"Cut Fruit & Vegetables",
	],
	SNACKS: [
		"Chocolate & Sweets",
		"Crackers & Crispbreads",
		"Crisps & Popcorn",
		"Nuts, Seeds & Dried Fruit",
		"Snack & Granola Bars",
	],
	OTHER: ["Other Food", "Not Food"],
} as const satisfies Record<CategoryId, readonly string[]>;

/** Every name in the canonical vocabulary, as a literal union. */
export type SubcategoryName =
	(typeof SUBCATEGORIES_BY_CATEGORY)[CategoryId][number];

/**
 * Subcategories that were renamed, by the name they had. Each keeps the id it
 * was first saved under (`subcategoryIdFor`), so what was filed there before
 * and after the rename is one subcategory, and the old name still finds it: it
 * is on saved rows, in receipts waiting on To review and in parked drafts.
 */
const RENAMED_SUBCATEGORIES: {
	[C in CategoryId]?: Record<
		string,
		(typeof SUBCATEGORIES_BY_CATEGORY)[C][number]
	>;
} = {
	MEAT_SEAFOOD: { "Fresh Beef, Pork & Lamb": "Fresh Meat" },
	SNACKS: { "Nuts & Dried Fruit": "Nuts, Seeds & Dried Fruit" },
	PANTRY: { "Rice, Pasta & Noodles": "Rice, Pasta & Grains" },
	FROZEN: { "Frozen Breakfast": "Frozen Bread & Pastry" },
};

/**
 * Subcategories nothing new goes in. They are never offered, but what was filed
 * under one still opens, counts and saves as it is.
 */
type RetiredSubcategoryName = "World Foods";

const RETIRED_SUBCATEGORIES: {
	[C in CategoryId]?: readonly RetiredSubcategoryName[];
} = {
	PANTRY: ["World Foods"],
};

/** A name an item can hold: one on the list, or a retired one it already had. */
export type HeldSubcategoryName = SubcategoryName | RetiredSubcategoryName;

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

/** The key a renamed subcategory's id was made from, by category and new key. */
const FIRST_KEYS: ReadonlyMap<string, string> = new Map(
	CATEGORY_IDS.flatMap((categoryId) =>
		Object.entries(RENAMED_SUBCATEGORIES[categoryId] ?? {}).map(
			([was, name]): [string, string] => [
				`${categoryId}:${subcategoryKey(name)}`,
				subcategoryKey(was),
			],
		),
	),
);

/**
 * The `subcategories` row id for a category and an already-resolved
 * subcategory name. The id never changes: a renamed subcategory keeps the one
 * its first name gave it.
 *
 * `name` must already be resolved (`canonicalizeSubcategory`), not raw typed
 * text — that's what the write path keys on.
 */
export function subcategoryIdFor(categoryId: CategoryId, name: string): string {
	const id = `${categoryId}:${subcategoryKey(name)}`;
	const firstKey = FIRST_KEYS.get(id);
	return firstKey === undefined ? id : `${categoryId}:${firstKey}`;
}

/**
 * The `product_types` row id a name had before the product list, when saving
 * made one up out of the subcategory and the name. Nothing new gets one; rows
 * saved then still have theirs, until they are moved to the list.
 */
export function oldProductTypeIdFor(
	subcategoryId: string,
	name: string,
): string {
	return `${subcategoryId}:${subcategoryKey(name)}`;
}

export interface Subcategory {
	id: string;
	category: CategoryId;
	name: HeldSubcategoryName;
}

/** Every subcategory an item can be in, retired ones included, by category and key. */
const BY_KEY: ReadonlyMap<string, Subcategory> = new Map(
	CATEGORY_IDS.flatMap((category) => {
		const entry = (
			spelling: string,
			name: HeldSubcategoryName,
		): [string, Subcategory] => [
			`${category}:${subcategoryKey(spelling)}`,
			{ id: subcategoryIdFor(category, name), category, name },
		];
		return [
			...Object.entries(RENAMED_SUBCATEGORIES[category] ?? {}).map(
				([was, name]) => entry(was, name),
			),
			...[
				...SUBCATEGORIES_BY_CATEGORY[category],
				...(RETIRED_SUBCATEGORIES[category] ?? []),
			].map((name) => entry(name, name)),
		];
	}),
);

const BY_ID: ReadonlyMap<string, Subcategory> = new Map(
	[...BY_KEY.values()].map((subcategory) => [subcategory.id, subcategory]),
);

/**
 * Resolve a subcategory name against a category's fixed list.
 *
 * A match returns the list's own spelling, so `salad leaves` and
 * `SALAD-LEAVES` both come back as `Salad Leaves` and only one of them can
 * ever reach the database. A name from before a rename comes back as the one it
 * has now, and a retired one as itself. Anything else — blank, a name from
 * another category, a name that is on no list — returns `null`: the list is
 * closed, so there is nothing to keep, and the caller treats it as "no
 * subcategory yet".
 */
export function canonicalizeSubcategory(
	categoryId: CategoryId,
	value: string,
): HeldSubcategoryName | null {
	return BY_KEY.get(`${categoryId}:${subcategoryKey(value)}`)?.name ?? null;
}

/** "Dairy & Eggs → Cheese", or nothing while there is no such place. */
export function placePath(place: {
	category: CategoryId;
	subcategory: string;
}): string {
	const name = canonicalizeSubcategory(place.category, place.subcategory);
	return name === null
		? ""
		: `${CATEGORY_DISPLAY_NAMES[place.category]} → ${name}`;
}

/** Every subcategory something can be filed under, retired ones included. */
export const ALL_SUBCATEGORIES: readonly Subcategory[] = [...BY_ID.values()];

/** The subcategory with this name, as the scan writes it: no two categories share one. */
export function subcategoryNamed(name: string): Subcategory | undefined {
	return ALL_SUBCATEGORIES.find((subcategory) => subcategory.name === name);
}

/**
 * The subcategory a stored id is, or undefined for one that was never on the
 * list. What a page shows is the name here and not the one on the row, which is
 * only ever the name it had when something was first filed under it.
 */
export function subcategoryById(id: string): Subcategory | undefined {
	return BY_ID.get(id);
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
