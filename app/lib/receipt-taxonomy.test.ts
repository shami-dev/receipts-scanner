import { describe, expect, it } from "vitest";
import {
	canonicalizeSubcategory,
	FALLBACK_SUBCATEGORY,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
	subcategoryOptions,
} from "~/lib/receipt-taxonomy";

/**
 * The strings here exercise a rule rather than being copied from the gold set,
 * which is gitignored and holds real purchases.
 */

describe("subcategoryKey", () => {
	it("ignores case", () => {
		expect(subcategoryKey("Produce")).toBe(subcategoryKey("produce"));
		expect(subcategoryKey("PRODUCE")).toBe("produce");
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
			expect(canonicalizeSubcategory("PROD", value)).toEqual({
				name: "Vegetables",
				canonical: true,
			});
		}
	});

	it("matches a multi-word name however it is spaced or punctuated", () => {
		expect(canonicalizeSubcategory("FROZEN", "ice cream")).toEqual({
			name: "Ice Cream",
			canonical: true,
		});
		expect(canonicalizeSubcategory("FROZEN", "Ice-Cream")).toEqual({
			name: "Ice Cream",
			canonical: true,
		});
	});

	it("carries an off-vocabulary name through as a proposal", () => {
		expect(canonicalizeSubcategory("PANTRY", "Sweets")).toEqual({
			name: "Sweets",
			canonical: false,
		});
	});

	it("trims and collapses a proposal's whitespace but never re-cases it", () => {
		expect(canonicalizeSubcategory("PANTRY", "  breakfast   cereal ")).toEqual({
			name: "breakfast cereal",
			canonical: false,
		});
	});

	it("is scoped per category, so a name canonical elsewhere is a proposal", () => {
		expect(canonicalizeSubcategory("DAIRY", "Milk")?.canonical).toBe(true);
		expect(canonicalizeSubcategory("CLEANING", "Milk")?.canonical).toBe(false);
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
				{ name: FALLBACK_SUBCATEGORY, canonical: true },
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
		const options = subcategoryOptions("PERSONAL", ["Shaving"], "Hygiene");
		expect(options.map((o) => o.name)).toEqual([
			"Cosmetics",
			"Hygiene",
			"Pharmacy",
			FALLBACK_SUBCATEGORY,
			"Shaving",
		]);
		expect(options.at(-1)).toEqual({ name: "Shaving", canonical: false });
	});

	it("offers the fallback under every category, exactly once", () => {
		for (const categoryId of ["OTHER", "DAIRY", "PROD"] as const) {
			const options = subcategoryOptions(categoryId, [], "Milk");
			expect(options.filter((o) => o.name === FALLBACK_SUBCATEGORY)).toEqual([
				{ name: FALLBACK_SUBCATEGORY, canonical: true },
			]);
		}
	});

	it("sorts the learned names alphabetically", () => {
		const options = subcategoryOptions(
			"PERSONAL",
			["Shaving", "Baby", "Nail Care"],
			"Hygiene",
		);
		expect(options.slice(4).map((o) => o.name)).toEqual([
			"Baby",
			"Nail Care",
			"Shaving",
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
			["Sweets", "sweets", "SWEETS"],
			"Snacks",
		);
		expect(options.filter((o) => o.name === "Sweets")).toHaveLength(1);
	});

	it("includes the current value when it is neither canonical nor stored", () => {
		// Without this a select could not represent its own value, and would
		// silently re-assign the line to whichever option rendered first.
		const options = subcategoryOptions("PANTRY", [], "Sweets");
		expect(options).toContainEqual({ name: "Sweets", canonical: false });
	});

	it("does not duplicate the current value when it is already offered", () => {
		const options = subcategoryOptions("PANTRY", [], "Snacks");
		expect(options.filter((o) => o.name === "Snacks")).toHaveLength(1);
	});

	it("ignores an empty current value and empty stored names", () => {
		const options = subcategoryOptions("OTHER", ["", "   "], "");
		expect(options.map((o) => o.name)).toEqual([
			"Miscellaneous",
			FALLBACK_SUBCATEGORY,
		]);
	});
});
