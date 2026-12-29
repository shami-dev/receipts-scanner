import { describe, expect, it } from "vitest";
import {
	ALL_SUBCATEGORIES,
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
	isNotFood,
	isValidCategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	SUBCATEGORY_NAMES,
	subcategoryById,
	subcategoryIdFor,
	subcategoryKey,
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
			"Frozen Meat & Fish",
		);
		expect(SUBCATEGORIES_BY_CATEGORY.FROZEN).toContain("Frozen Meat & Fish");
	});

	it("files canned fish under MEAT_SEAFOOD and everything else canned under PANTRY", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.MEAT_SEAFOOD).toContain(
			"Canned Fish & Seafood",
		);
		expect(SUBCATEGORIES_BY_CATEGORY.PANTRY).toContain("Cans & Jars");
	});

	it("gives alcohol a first-class home under BEVERAGES", () => {
		expect(SUBCATEGORIES_BY_CATEGORY.BEVERAGES).toContain("Alcohol");
	});

	it("offers 'Not Food' as the backstop under OTHER only", () => {
		for (const id of CATEGORY_IDS) {
			if (id === "OTHER") {
				expect(SUBCATEGORIES_BY_CATEGORY[id]).toContain("Not Food");
			} else {
				expect(SUBCATEGORIES_BY_CATEGORY[id]).not.toContain("Not Food");
			}
		}
	});

	it("has no 'Uncategorized' — an unplaced item waits for a pick instead", () => {
		for (const name of SUBCATEGORY_NAMES) {
			expect(subcategoryKey(name)).not.toMatch(/^uncategori[sz]ed$/);
		}
	});

	it("lists every name once in the flat list the classifier answers from", () => {
		expect(SUBCATEGORY_NAMES).toEqual(
			CATEGORY_IDS.flatMap((id) => [...SUBCATEGORIES_BY_CATEGORY[id]]),
		);
	});

	it("has 62 subcategories", () => {
		expect(SUBCATEGORY_NAMES).toHaveLength(62);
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
		expect(subcategoryKey("Cured/Smoked Meat!")).toBe("cured-smoked-meat");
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

	it("matches the id lineTaxonomy derives at write time", () => {
		expect(subcategoryIdFor("DAIRY", "Milk")).toBe("DAIRY:milk");
	});

	it("folds case, accents and punctuation the same way subcategoryKey does", () => {
		expect(subcategoryIdFor("PRODUCE", "fresh fruit")).toBe(
			subcategoryIdFor("PRODUCE", "FRESH FRUIT"),
		);
	});
});

describe("canonicalizeSubcategory", () => {
	it("returns the list's own spelling for any casing of it", () => {
		for (const value of [
			"Fresh Vegetables",
			"fresh vegetables",
			"FRESH VEGETABLES",
		]) {
			expect(canonicalizeSubcategory("PRODUCE", value)).toBe(
				"Fresh Vegetables",
			);
		}
	});

	it("matches a multi-word name however it is spaced or punctuated", () => {
		expect(canonicalizeSubcategory("FROZEN", "frozen meals & pizza")).toBe(
			"Frozen Meals & Pizza",
		);
		expect(canonicalizeSubcategory("FROZEN", "Frozen-Meals-Pizza")).toBe(
			"Frozen Meals & Pizza",
		);
	});

	it("returns null for a name on no list — the list is closed", () => {
		expect(canonicalizeSubcategory("PANTRY", "Pickles")).toBeNull();
		expect(canonicalizeSubcategory("OTHER", "Uncategorized")).toBeNull();
	});

	it("is scoped per category, so a name from another list is null", () => {
		expect(canonicalizeSubcategory("DAIRY", "Cheese")).toBe("Cheese");
		expect(canonicalizeSubcategory("DELI", "Cheese")).toBeNull();
	});

	it("returns null when there is no name at all", () => {
		expect(canonicalizeSubcategory("OTHER", "")).toBeNull();
		expect(canonicalizeSubcategory("OTHER", "   ")).toBeNull();
		expect(canonicalizeSubcategory("OTHER", "***")).toBeNull();
	});
});

describe("a renamed subcategory", () => {
	const RENAMED = [
		[
			"MEAT_SEAFOOD",
			"Fresh Beef, Pork & Lamb",
			"Fresh Meat",
			"MEAT_SEAFOOD:fresh-beef-pork-lamb",
		],
		[
			"SNACKS",
			"Nuts & Dried Fruit",
			"Nuts, Seeds & Dried Fruit",
			"SNACKS:nuts-dried-fruit",
		],
		[
			"PANTRY",
			"Rice, Pasta & Noodles",
			"Rice, Pasta & Grains",
			"PANTRY:rice-pasta-noodles",
		],
		[
			"FROZEN",
			"Frozen Breakfast",
			"Frozen Bread & Pastry",
			"FROZEN:frozen-breakfast",
		],
	] as const;

	it.each(
		RENAMED,
	)("in %s, from %s, is one subcategory under both names", (category, was, name, id) => {
		expect(canonicalizeSubcategory(category, was)).toBe(name);
		expect(canonicalizeSubcategory(category, name)).toBe(name);
		// The id saved receipts already have.
		expect(subcategoryIdFor(category, name)).toBe(id);
		expect(subcategoryById(id)).toEqual({ id, category, name });
		expect(SUBCATEGORY_NAMES).toContain(name);
		expect(SUBCATEGORY_NAMES).not.toContain(was);
	});
});

describe("World Foods", () => {
	it("is still a place an item can be in, but is never offered", () => {
		expect(canonicalizeSubcategory("PANTRY", "World Foods")).toBe(
			"World Foods",
		);
		expect(subcategoryById("PANTRY:world-foods")?.name).toBe("World Foods");
		expect(SUBCATEGORY_NAMES).not.toContain("World Foods");
		expect(getSubcategoriesForCategory("PANTRY")).not.toContain("World Foods");
	});
});

describe("subcategoryById", () => {
	it("knows every subcategory by the id it is stored under", () => {
		for (const category of CATEGORY_IDS) {
			for (const name of SUBCATEGORIES_BY_CATEGORY[category]) {
				expect(subcategoryById(subcategoryIdFor(category, name))?.name).toBe(
					name,
				);
			}
		}
		expect(ALL_SUBCATEGORIES).toHaveLength(SUBCATEGORY_NAMES.length + 1);
	});

	it("knows nothing of an id that was never on the list", () => {
		expect(subcategoryById("PANTRY:sweets")).toBeUndefined();
		// Its new name makes no id of its own.
		expect(subcategoryById("MEAT_SEAFOOD:fresh-meat")).toBeUndefined();
	});
});

describe("getSubcategoriesForCategory", () => {
	it("returns exactly the category's list, in order", () => {
		expect(getSubcategoriesForCategory("BABY")).toEqual([
			"Baby Food",
			"Baby Formula",
			"Baby Cereals & Snacks",
		]);
	});
});

describe("isNotFood", () => {
	it("is true only for OTHER / Not Food, however it is spelled", () => {
		expect(isNotFood({ category: "OTHER", subcategory: "Not Food" })).toBe(
			true,
		);
		expect(isNotFood({ category: "OTHER", subcategory: "not food" })).toBe(
			true,
		);
		expect(isNotFood({ category: "OTHER", subcategory: "Other Food" })).toBe(
			false,
		);
		expect(isNotFood({ category: "DAIRY", subcategory: "Not Food" })).toBe(
			false,
		);
	});
});
