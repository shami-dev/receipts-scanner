/**
 * Receipt taxonomy: the closed set of category IDs, the canonical subcategory
 * vocabulary under each, and the key that decides when two spellings of a
 * subcategory are the same one.
 *
 * The vocabulary is *canonical*, not locked. Pass 2 may propose a name outside
 * it — that is the roadmap's entity-resolution layer 3, and a taxonomy that
 * could never grow would quietly file every unanticipated product under
 * "Uncategorized". What it may not do is drift: `chicken` and `Chicken` are one
 * subcategory, and `Chocolate` typed twice must not become two rows that split
 * every total between them.
 *
 * `subcategoryKey` is what makes that true, and it is deliberately the *same*
 * function that derives a subcategory's primary key in `receipts.server.ts`.
 * Matching against the canonical set and colliding in the database therefore
 * cannot disagree — before, they did: the lookup compared display names while
 * the id was built from a normalised one, so `produce` missed a stored
 * `Produce` and then tried to insert the id that row already held.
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
	BABY: "Baby & Infant Food",
	BAKERY: "Bakery",
	BEVERAGES: "Beverages",
	DAIRY: "Dairy & Refrigerated",
	DELI: "Deli & Prepared Foods",
	NUTRITION: "Dietary & Sports Nutrition",
	FROZEN: "Frozen Foods",
	MEAT_SEAFOOD: "Meat & Seafood",
	PANTRY: "Pantry",
	PRODUCE: "Produce",
	SNACKS: "Snacks & Confectionery",
	OTHER: "Other",
};

/**
 * The canonical subcategory vocabulary, per category. `as const` rather than a
 * plain `readonly string[]` so that `SubcategoryName` below is the literal
 * union — the type `subcategory-emoji.ts` and the tests check their own maps
 * against at compile time, instead of hoping the two stay in step.
 *
 * British English throughout ("Savoury", not "Savory"). State of matter comes
 * first: everything frozen files under `FROZEN`, whatever it is, so there is
 * no "Frozen Fish" here under `MEAT_SEAFOOD`. Canned or jarred fish and
 * seafood is `MEAT_SEAFOOD / Canned Fish & Seafood`; every other canned or
 * jarred item is `PANTRY / Beans, Canned & Jarred Goods`. The full set of
 * overlap rules lives in `openai.server.ts`'s `buildClassificationPrompt`.
 */
export const SUBCATEGORIES_BY_CATEGORY = {
	BABY: [
		"Baby Food, Purees & Pouches",
		"Infant Formula",
		"Infant Cereals & Toddler Snacks",
	],
	BAKERY: [
		"Breads, Rolls & Baguettes",
		"Cakes, Pies & Pastries",
		"Cookies, Biscuits & Sweet Treats",
		"Tortillas & Flatbreads",
	],
	BEVERAGES: [
		"Alcoholic Beverages",
		"Coffee, Tea & Infusions",
		"Energy & Sports Drinks",
		"Juices & Nectars",
		"Soft Drinks & Mixers",
		"Water & Hydration",
	],
	DAIRY: [
		"Butter & Margarine",
		"Cheese",
		"Dairy Alternatives (Plant-Based)",
		"Eggs",
		"Milk & Cream",
		"Refrigerated Doughs & Desserts",
		"Yogurt & Cultured Dairy",
	],
	DELI: [
		"Prepared & Ready Meals",
		"Prepared Salads & Sides",
		"Rotisserie & Hot Bar",
		"Sliced Deli Meats & Cheeses",
	],
	NUTRITION: [
		"Energy & Protein Bars",
		"Food Supplements & Vitamins",
		"Meal Replacements & Shakes",
		"Protein Powders",
	],
	FROZEN: [
		"Frozen Breakfast",
		"Frozen Desserts & Ice Cream",
		"Frozen Fruits & Vegetables",
		"Frozen Meals & Pizza",
		"Frozen Meat, Poultry & Seafood",
	],
	MEAT_SEAFOOD: [
		"Canned Fish & Seafood",
		"Fresh Beef, Pork, Veal & Lamb",
		"Fresh Poultry",
		"Fresh & Chilled Seafood",
		"Plant-Based Meat Alternatives",
		"Processed, Cured & Smoked Meat/Fish",
	],
	PANTRY: [
		"Baking Supplies, Flour & Mixes",
		"Beans, Canned & Jarred Goods",
		"Breakfast & Oats/Cereal",
		"Condiments, Sauces, Dressings & Oils",
		"Grains, Rice, Pasta & Noodles",
		"International & Regional Foods",
		"Packaged & Boxed Meals",
		"Seasonings, Spices & Herbs",
		"Soups & Broths",
		"Spreads, Jams, Honey & Syrups",
	],
	PRODUCE: [
		"Fresh Fruit",
		"Fresh Herbs",
		"Fresh Vegetables",
		"Packaged Salads & Greens",
		"Prepared Fruit & Vegetables",
	],
	SNACKS: [
		"Chocolate, Candy & Sweets",
		"Crackers & Crispbreads",
		"Crisps, Chips, Pretzels & Popcorn",
		"Nuts, Seeds & Dried Fruit",
		"Snack & Granola Bars",
	],
	OTHER: ["Other Edible Products", "Not food", "Uncategorized"],
} as const satisfies Record<CategoryId, readonly string[]>;

/** Every name in the canonical vocabulary, as a literal union. */
export type SubcategoryName =
	(typeof SUBCATEGORIES_BY_CATEGORY)[CategoryId][number];

/**
 * The subcategory a line falls back to when nothing else is known — a blank
 * row the user added, or a classification with no usable name on it. Typed
 * against the vocabulary so it cannot rot into a string the set doesn't hold.
 *
 * Canonical under **every** category, not just the `OTHER` it is listed under.
 * A `DAIRY` line with no usable subcategory is filed `DAIRY:uncategorized`,
 * and that row is a legitimate "not filed yet" — flagging it as a *proposal*
 * would be telling the user the model suggested a new word when nothing
 * suggested anything. Offering it everywhere also gives a reviewer an honest
 * option when none of the names fit, instead of forcing a mis-file.
 */
export const FALLBACK_SUBCATEGORY: SubcategoryName = "Uncategorized";

const FALLBACK_KEY = "uncategorized";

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
 * subcategory name — the same derivation `findOrCreateSubcategory` uses at
 * write time (`receipts.server.ts`), duplicated here so the review screen can
 * look up a subcategory's own product types before anything is saved.
 *
 * `name` must already be resolved (e.g. `canonicalizeSubcategory(...)?.name`),
 * not raw typed text — that's what the write path keys on.
 */
export function subcategoryIdFor(categoryId: CategoryId, name: string): string {
	return `${categoryId}:${subcategoryKey(name)}`;
}

/** Canonical names for a category, indexed by key. Built once per category. */
const CANONICAL_BY_KEY: Map<CategoryId, Map<string, string>> = new Map(
	CATEGORY_IDS.map((categoryId) => [
		categoryId,
		new Map(
			SUBCATEGORIES_BY_CATEGORY[categoryId].map((name) => [
				subcategoryKey(name),
				name as string,
			]),
		),
	]),
);

/**
 * A subcategory name resolved against the canonical vocabulary.
 *
 * `canonical: false` is not an error and not a rejection — it is a *proposal*,
 * carried through to the review screen where a human either keeps it or picks
 * a canonical name instead. Coercing it to "Uncategorized" here would throw
 * away the one piece of information that says the vocabulary has a gap.
 */
export interface CanonicalSubcategory {
	/** The name to store and display. */
	name: string;
	/** Whether `name` came from the canonical set for its category. */
	canonical: boolean;
}

/**
 * Resolve a subcategory name against a category's canonical vocabulary.
 *
 * A canonical match returns the vocabulary's own spelling, so `chicken` and
 * `CHICKEN` both come back as `Chicken` and only one of them can ever reach
 * the database. Anything else comes back as the caller's own text — trimmed
 * and space-collapsed, but never re-cased, because inventing a capitalisation
 * is just a second kind of drift.
 *
 * Returns `null` when the value carries no letters or digits at all; there is
 * no name in it to canonicalise, and a caller that has one wants
 * `FALLBACK_SUBCATEGORY`, not `""`.
 */
export function canonicalizeSubcategory(
	categoryId: CategoryId,
	value: string,
): CanonicalSubcategory | null {
	const key = subcategoryKey(value);
	if (key === "") return null;
	if (key === FALLBACK_KEY) {
		return { name: FALLBACK_SUBCATEGORY, canonical: true };
	}

	const canonicalName = CANONICAL_BY_KEY.get(categoryId)?.get(key);
	if (canonicalName !== undefined) {
		return { name: canonicalName, canonical: true };
	}

	return { name: value.trim().replace(/\s+/g, " "), canonical: false };
}

/**
 * Returns the canonical subcategory names for a category (for prompts and for
 * the review screen's select).
 */
export function getSubcategoriesForCategory(
	categoryId: CategoryId,
): readonly string[] {
	return SUBCATEGORIES_BY_CATEGORY[categoryId] ?? [];
}

/**
 * The options a review select offers for a category: the canonical vocabulary,
 * plus any name already stored under that category, plus the value currently
 * on the line.
 *
 * The union is what stops an accepted proposal from being re-flagged as a
 * proposal on every future receipt — once "Sweets" is in the database it is
 * offered like any other name, so the vocabulary genuinely grows instead of
 * the same gap being rediscovered forever. `known` comes from the loader; it
 * is a global table, and one already keyed by category.
 *
 * Ordering is canonical-first, then the learned names alphabetically, so the
 * curated vocabulary stays at the top of the list where it is the easy pick.
 * `current` is included even when it is neither, so a select can always
 * represent its own value — an option that isn't there would silently
 * re-assign the line.
 */
export function subcategoryOptions(
	categoryId: CategoryId,
	known: readonly string[],
	current: string,
): { name: string; canonical: boolean }[] {
	// The fallback closes every list, whatever the category, so a reviewer who
	// finds nothing that fits has somewhere honest to put the line. `OTHER`
	// already lists it, hence the dedupe rather than an unconditional append.
	const canonical = [
		...getSubcategoriesForCategory(categoryId).filter(
			(name) => subcategoryKey(name) !== FALLBACK_KEY,
		),
		FALLBACK_SUBCATEGORY as string,
	];
	const seen = new Set(canonical.map(subcategoryKey));

	const learned: string[] = [];
	for (const name of known) {
		const key = subcategoryKey(name);
		if (key === "" || seen.has(key)) continue;
		seen.add(key);
		learned.push(name);
	}
	learned.sort((a, b) => a.localeCompare(b));

	const options = [
		...canonical.map((name) => ({ name: name as string, canonical: true })),
		...learned.map((name) => ({ name, canonical: false })),
	];

	const currentKey = subcategoryKey(current);
	if (currentKey !== "" && !seen.has(currentKey)) {
		options.push({ name: current, canonical: false });
	}

	return options;
}
