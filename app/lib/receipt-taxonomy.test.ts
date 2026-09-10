import { describe, expect, it } from "vitest";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	canonicalizeSubcategory,
	FALLBACK_SUBCATEGORY,
	isValidCategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
	subcategoryOptions,
} from "~/lib/receipt-taxonomy";

/**
 * The strings here exercise a rule rather than being copied from the gold set,
 * which is gitignored and holds real purchases.
 */

describe("the taxonomy shape", () => {
	it("is food-only: eleven categories, no Cleaning or Personal", () => {
		expect(CATEGORY_IDS).toHaveLength(11);
		expect(CATEGORY_IDS).not.toContain("CLEANING");
		expect(CATEGORY_IDS).not.toContain("PERSONAL");
	});

	it("has a display name for every category", () => {
		for (const id of CATEGORY_IDS) {
			expect(CATEGORY_DISPLAY_NAMES[id]).toBeTruthy();
		}
	});

	it("keeps everything frozen under FROZEN, not split across FISH", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.FISH).not.toContain("Frozen Fish");
		expect(SUBCATEGORIES_BY_CATEGORY.FROZEN).toContain("Frozen Fish & Seafood");
	});

	it("files canned fish under FISH and everything else canned under PANTRY", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.FISH).toContain("Canned Fish");
		expect(SUBCATEGORIES_BY_CATEGORY.PANTRY).toContain("Canned & Jarred Foods");
	});

	it("offers the fallback subcategory under OTHER", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.OTHER).toContain(FALLBACK_SUBCATEGORY);
	});
});

describe("isValidCategoryId", () => {
	it("accepts a current id and rejects a retired one", () => {
		expect(isValidCategoryId("FRUIT_VEG")).toBe(true);
		expect(isValidCategoryId("PROD")).toBe(false);
		expect(isValidCategoryId("CLEANING")).toBe(false);
		expect(isValidCategoryId(undefined)).toBe(false);
	});
});

describe("subcategoryKey", () => {
	it("ignores case", () => {
		expect(subcategoryKey("Chicken")).toBe(subcategoryKey("chicken"));
		expect(subcategoryKey("CHICKEN")).toBe("chicken");
	});

	it("strips accents", () => {
		expect(subcategoryKey("Pêssego")).toBe("pessego");
	});

	it("collapses punctuation and repeated whitespace to one separator", () => {
		expect(subcategoryKey("Ice Cream")).toBe("ice-cream");
		expect(subcategoryKey("ice-cream")).toBe("ice-cream");
		expect(subcategoryKey("Ice  Cream")).toBe("ice-cream");
		expect(subcategoryKey("  Ice / Cream  ")).toBe("ice-cream");
	});

	it("returns an empty key for a value carrying no letters or digits", () => {
		expect(subcategoryKey("")).toBe("");
		expect(subcategoryKey("   ")).toBe("");
		expect(subcategoryKey("--/--")).toBe("");
	});

	it("keeps names apart that differ by more than spelling", () => {
		// Merging these is entity-resolution layer 2, deliberately deferred —
		// and a false merge here could not be undone.
		expect(subcategoryKey("Snack")).not.toBe(subcategoryKey("Snacks"));
	});

	it("is idempotent, so a stored key re-keys to itself", () => {
		for (const name of Object.values(SUBCATEGORIES_BY_CATEGORY).flat()) {
			const key = subcategoryKey(name);
			expect(subcategoryKey(key)).toBe(key);
		}
	});
});

describe("canonicalizeSubcategory", () => {
	it("returns the vocabulary's own spelling for any casing of it", () => {
		for (const value of ["Vegetables", "vegetables", "VEGETABLES"]) {
			expect(canonicalizeSubcategory("FRUIT_VEG", value)).toEqual({
				name: "Vegetables",
				canonical: true,
			});
		}
	});

	it("matches a multi-word name however it is spaced or punctuated", () => {
		expect(canonicalizeSubcategory("FROZEN", "frozen meals")).toEqual({
			name: "Frozen Meals",
			canonical: true,
		});
		expect(canonicalizeSubcategory("FROZEN", "Frozen-Meals")).toEqual({
			name: "Frozen Meals",
			canonical: true,
		});
	});

	it("carries an off-vocabulary name through as a proposal", () => {
		expect(canonicalizeSubcategory("PANTRY", "Pickles")).toEqual({
			name: "Pickles",
			canonical: false,
		});
	});

	it("trims and collapses a proposal's whitespace but never re-cases it", () => {
		expect(canonicalizeSubcategory("PANTRY", "  stock   cubes ")).toEqual({
			name: "stock cubes",
			canonical: false,
		});
	});

	it("is scoped per category, so a name canonical elsewhere is a proposal", () => {
		expect(canonicalizeSubcategory("DAIRY", "Milk")?.canonical).toBe(true);
		expect(canonicalizeSubcategory("DRINKS", "Milk")?.canonical).toBe(false);
	});

	it("returns null when there is no name to canonicalise", () => {
		expect(canonicalizeSubcategory("OTHER", "")).toBeNull();
		expect(canonicalizeSubcategory("OTHER", "   ")).toBeNull();
		expect(canonicalizeSubcategory("OTHER", "***")).toBeNull();
	});

	it("treats the fallback as canonical under every category", () => {
		// A line with no usable subcategory is unfiled, not a proposal — saying
		// "proposed" would claim the model suggested a word when it suggested
		// nothing.
		for (const categoryId of ["OTHER", "DAIRY", "PANTRY"] as const) {
			expect(canonicalizeSubcategory(categoryId, FALLBACK_SUBCATEGORY)).toEqual(
				{
					name: FALLBACK_SUBCATEGORY,
					canonical: true,
				},
			);
			expect(canonicalizeSubcategory(categoryId, "uncategorized")).toEqual({
				name: FALLBACK_SUBCATEGORY,
				canonical: true,
			});
		}
	});
});

describe("subcategoryOptions", () => {
	it("puts the canonical vocabulary first, learned names after", () => {
		const options = subcategoryOptions("DAIRY", ["Kefir"], "Milk");
		expect(options.map((o) => o.name)).toEqual([
			"Milk",
			"Yogurt",
			"Cheese",
			"Butter & Margarine",
			"Cream",
			"Eggs",
			"Dairy Alternatives",
			FALLBACK_SUBCATEGORY,
			"Kefir",
		]);
		expect(options.at(-1)).toEqual({ name: "Kefir", canonical: false });
	});

	it("offers the fallback under every category, exactly once", () => {
		for (const categoryId of ["OTHER", "DAIRY", "FRUIT_VEG"] as const) {
			const options = subcategoryOptions(categoryId, [], "Milk");
			expect(options.filter((o) => o.name === FALLBACK_SUBCATEGORY)).toEqual([
				{ name: FALLBACK_SUBCATEGORY, canonical: true },
			]);
		}
	});

	it("sorts the learned names alphabetically", () => {
		const options = subcategoryOptions(
			"DAIRY",
			["Kefir", "Buttermilk", "Quark"],
			"Milk",
		);
		expect(options.slice(8).map((o) => o.name)).toEqual([
			"Buttermilk",
			"Kefir",
			"Quark",
		]);
	});

	it("does not offer a learned name that is a canonical one respelled", () => {
		const options = subcategoryOptions("DAIRY", ["milk", "MILK"], "Milk");
		expect(options.filter((o) => subcategoryKey(o.name) === "milk")).toEqual([
			{ name: "Milk", canonical: true },
		]);
	});

	it("offers a learned name only once however many spellings are stored", () => {
		const options = subcategoryOptions(
			"PANTRY",
			["Pickles", "pickles", "PICKLES"],
			"Spreads",
		);
		expect(options.filter((o) => o.name === "Pickles")).toHaveLength(1);
	});

	it("includes the current value when it is neither canonical nor stored", () => {
		// Without this a select could not represent its own value, and would
		// silently re-assign the line to whichever option rendered first.
		const options = subcategoryOptions("PANTRY", [], "Pickles");
		expect(options).toContainEqual({ name: "Pickles", canonical: false });
	});

	it("does not duplicate the current value when it is already offered", () => {
		const options = subcategoryOptions("PANTRY", [], "Spreads");
		expect(options.filter((o) => o.name === "Spreads")).toHaveLength(1);
	});

	it("ignores an empty current value and empty stored names", () => {
		const options = subcategoryOptions("OTHER", ["", "   "], "");
		expect(options.map((o) => o.name)).toEqual([
			"Baby Food",
			"Infant Formula",
			"Dietary & Sports Nutrition",
			"Plant-Based Foods",
			"Ready Meals",
			"Food Supplements",
			"Other Edible Products",
			FALLBACK_SUBCATEGORY,
		]);
	});
});
