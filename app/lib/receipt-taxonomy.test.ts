import { describe, expect, it } from "vitest";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	canonicalizeSubcategory,
	FALLBACK_SUBCATEGORY,
	isValidCategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryIdFor,
	subcategoryKey,
	subcategoryOptions,
} from "~/lib/receipt-taxonomy";

/**
 * The strings here exercise a rule rather than being copied from the gold set,
 * which is gitignored and holds real purchases.
 */

describe("the taxonomy shape", () => {
	it("is food-only: twelve categories, no Cleaning or Personal", () => {
		expect(CATEGORY_IDS).toHaveLength(12);
		expect(CATEGORY_IDS).not.toContain("CLEANING");
		expect(CATEGORY_IDS).not.toContain("PERSONAL");
	});

	it("has a display name for every category", () => {
		for (const id of CATEGORY_IDS) {
			expect(CATEGORY_DISPLAY_NAMES[id]).toBeTruthy();
		}
	});

	it("keeps everything frozen under FROZEN, not split across MEAT_SEAFOOD", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.MEAT_SEAFOOD).not.toContain(
			"Frozen Meat, Poultry & Seafood",
		);
		expect(SUBCATEGORIES_BY_CATEGORY.FROZEN).toContain(
			"Frozen Meat, Poultry & Seafood",
		);
	});

	it("files canned fish under MEAT_SEAFOOD and everything else canned under PANTRY", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.MEAT_SEAFOOD).toContain(
			"Canned Fish & Seafood",
		);
		expect(SUBCATEGORIES_BY_CATEGORY.PANTRY).toContain(
			"Beans, Canned & Jarred Goods",
		);
	});

	it("gives alcohol a first-class home under BEVERAGES", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.BEVERAGES).toContain(
			"Alcoholic Beverages",
		);
	});

	it("offers 'Not food' as the backstop under OTHER only", () => {
		for (const id of CATEGORY_IDS) {
			if (id === "OTHER") {
				expect(SUBCATEGORIES_BY_CATEGORY[id]).toContain("Not food");
			} else {
				expect(SUBCATEGORIES_BY_CATEGORY[id]).not.toContain("Not food");
			}
		}
	});

	it("offers the fallback subcategory under OTHER", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.OTHER).toContain(FALLBACK_SUBCATEGORY);
	});

	it("has no subcategoryKey collision within or across categories", () => {
		const seen = new Map<string, string>();
		for (const [categoryId, names] of Object.entries(
			SUBCATEGORIES_BY_CATEGORY,
		)) {
			for (const name of names) {
				const key = subcategoryKey(name);
				const owner = seen.get(key);
				expect(owner, `"${name}" (${categoryId}) collides with ${owner}`).toBe(
					undefined,
				);
				seen.set(key, `"${name}" (${categoryId})`);
			}
		}
	});
});

describe("isValidCategoryId", () => {
	it("accepts a current id and rejects a retired one", () => {
		expect(isValidCategoryId("PRODUCE")).toBe(true);
		expect(isValidCategoryId("PROD")).toBe(false);
		expect(isValidCategoryId("CLEANING")).toBe(false);
		expect(isValidCategoryId(undefined)).toBe(false);
	});

	it("rejects every id retired by the taxonomy v3 vocabulary swap", () => {
		for (const retired of ["FRUIT_VEG", "MEAT", "FISH", "GRAINS", "DRINKS"]) {
			expect(isValidCategoryId(retired)).toBe(false);
		}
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

	it("treats punctuation-heavy names as the same key", () => {
		expect(subcategoryKey("Processed, Cured & Smoked Meat/Fish")).toBe(
			"processed-cured-smoked-meat-fish",
		);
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

describe("subcategoryIdFor", () => {
	it("joins the category id and the subcategory key with a colon", () => {
		expect(subcategoryIdFor("PRODUCE", "Fresh Fruit")).toBe(
			`PRODUCE:${subcategoryKey("Fresh Fruit")}`,
		);
	});

	it("matches the id findOrCreateSubcategory derives at write time", () => {
		expect(subcategoryIdFor("DAIRY", "Milk")).toBe("DAIRY:milk");
	});

	it("folds case, accents and punctuation the same way subcategoryKey does", () => {
		expect(subcategoryIdFor("PRODUCE", "fresh fruit")).toBe(
			subcategoryIdFor("PRODUCE", "FRESH FRUIT"),
		);
	});
});

describe("canonicalizeSubcategory", () => {
	it("returns the vocabulary's own spelling for any casing of it", () => {
		for (const value of [
			"Fresh Vegetables",
			"fresh vegetables",
			"FRESH VEGETABLES",
		]) {
			expect(canonicalizeSubcategory("PRODUCE", value)).toEqual({
				name: "Fresh Vegetables",
				canonical: true,
			});
		}
	});

	it("matches a multi-word name however it is spaced or punctuated", () => {
		expect(canonicalizeSubcategory("FROZEN", "frozen meals & pizza")).toEqual({
			name: "Frozen Meals & Pizza",
			canonical: true,
		});
		expect(canonicalizeSubcategory("FROZEN", "Frozen-Meals-Pizza")).toEqual({
			name: "Frozen Meals & Pizza",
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
		expect(canonicalizeSubcategory("DAIRY", "Cheese")?.canonical).toBe(true);
		expect(canonicalizeSubcategory("DELI", "Cheese")?.canonical).toBe(false);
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
		const options = subcategoryOptions("DAIRY", ["Kefir"], "Milk & Cream");
		expect(options.map((o) => o.name)).toEqual([
			"Butter & Margarine",
			"Cheese",
			"Dairy Alternatives (Plant-Based)",
			"Eggs",
			"Milk & Cream",
			"Refrigerated Doughs & Desserts",
			"Yogurt & Cultured Dairy",
			FALLBACK_SUBCATEGORY,
			"Kefir",
		]);
		expect(options.at(-1)).toEqual({ name: "Kefir", canonical: false });
	});

	it("offers the fallback under every category, exactly once", () => {
		for (const categoryId of ["OTHER", "DAIRY", "PRODUCE"] as const) {
			const options = subcategoryOptions(categoryId, [], "Milk & Cream");
			expect(options.filter((o) => o.name === FALLBACK_SUBCATEGORY)).toEqual([
				{ name: FALLBACK_SUBCATEGORY, canonical: true },
			]);
		}
	});

	it("sorts the learned names alphabetically", () => {
		const options = subcategoryOptions(
			"DAIRY",
			["Kefir", "Buttermilk", "Quark"],
			"Milk & Cream",
		);
		expect(options.slice(8).map((o) => o.name)).toEqual([
			"Buttermilk",
			"Kefir",
			"Quark",
		]);
	});

	it("does not offer a learned name that is a canonical one respelled", () => {
		const options = subcategoryOptions(
			"DAIRY",
			["milk & cream", "MILK & CREAM"],
			"Milk & Cream",
		);
		expect(
			options.filter((o) => subcategoryKey(o.name) === "milk-cream"),
		).toEqual([{ name: "Milk & Cream", canonical: true }]);
	});

	it("offers a learned name only once however many spellings are stored", () => {
		const options = subcategoryOptions(
			"PANTRY",
			["Pickles", "pickles", "PICKLES"],
			"Spreads, Jams, Honey & Syrups",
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
		const options = subcategoryOptions(
			"PANTRY",
			[],
			"Spreads, Jams, Honey & Syrups",
		);
		expect(
			options.filter((o) => o.name === "Spreads, Jams, Honey & Syrups"),
		).toHaveLength(1);
	});

	it("ignores an empty current value and empty stored names", () => {
		const options = subcategoryOptions("BABY", ["", "   "], "");
		expect(options.map((o) => o.name)).toEqual([
			"Baby Food, Purees & Pouches",
			"Infant Formula",
			"Infant Cereals & Toddler Snacks",
			FALLBACK_SUBCATEGORY,
		]);
	});
});
