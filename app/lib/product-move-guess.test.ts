import { describe, expect, it } from "vitest";
import { homeIdOf } from "~/lib/product-filing";
import { LISTED_PRODUCTS } from "~/lib/product-list";
import {
	isOpenSubcategory,
	type Suggestion,
	suggestDestination,
} from "~/lib/product-move-guess";
import { type CategoryId, subcategoryIdFor } from "~/lib/receipt-taxonomy";

function suggest(
	name: string,
	[category, subcategory]: [CategoryId, string],
	...printedNames: string[]
): Suggestion {
	return suggestDestination({
		name,
		subcategoryId: subcategoryIdFor(category, subcategory),
		printedNames,
	});
}

/** A suggestion in short: how sure, and where to. */
const inShort = ({ certainty, to }: Suggestion): string =>
	`${certainty}: ${"product" in to ? to.product.name : `${to.place.name} / ${to.name}`}`;

describe("suggestDestination", () => {
	it("is sure of every name on the list in its own home", () => {
		for (const product of LISTED_PRODUCTS) {
			const suggestion = suggestDestination({
				name: product.name.toLowerCase(),
				subcategoryId: homeIdOf(product),
				printedNames: [],
			});
			expect(suggestion).toMatchObject({ certainty: "sure", to: { product } });
		}
	});

	it("is sure of a listed name wherever it was", () => {
		expect(inShort(suggest("Bananas", ["OTHER", "Other Food"]))).toBe(
			"sure: Bananas",
		);
		expect(inShort(suggest("Bananas", ["PANTRY", "World Foods"]))).toBe(
			"sure: Bananas",
		);
	});

	it("is sure of a plural in the same category", () => {
		expect(inShort(suggest("Banana", ["PRODUCE", "Fresh Fruit"]))).toBe(
			"sure: Bananas",
		);
	});

	it("asks when a listed name means something else where it was", () => {
		const suggestion = suggest("Tomatoes", ["PANTRY", "Cans & Jars"]);
		expect(inShort(suggestion)).toBe("unsure: Canned tomatoes");
		expect(suggestion.others.map(({ name }) => name)).toEqual(["Tomatoes"]);
	});

	it("keeps a name the list has nothing like, where it was", () => {
		expect(inShort(suggest("Shoe laces", ["OTHER", "Not Food"]))).toBe(
			"unlisted: Not Food / Shoe laces",
		);
	});

	it("never leaves one in a retired subcategory, and asks about the new one", () => {
		const suggestion = suggest("Zorgle", ["PANTRY", "World Foods"], "ZRG 500");
		expect(suggestion.certainty).toBe("unsure");
		expect(inShort(suggestion)).toBe("unsure: Other Food / Zorgle");
	});

	it("has a name for one that is only signs, so the file can be read back", () => {
		expect(inShort(suggest("***", ["PANTRY", "Cans & Jars"]))).toBe(
			"unsure: Cans & Jars / Unnamed",
		);
		expect(inShort(suggest("?", ["PANTRY", "World Foods"]))).toBe(
			"unsure: Other Food / Unnamed",
		);
	});

	it("never suggests itself as another option", () => {
		for (const name of ["Tomatoes", "Chicken", "Milk", "Orange Juice"]) {
			const { to, others } = suggest(name, ["PANTRY", "Cans & Jars"]);
			if ("product" in to) expect(others).not.toContain(to.product);
			expect(new Set(others).size).toBe(others.length);
		}
	});
});

describe("isOpenSubcategory", () => {
	it("knows the retired ones and the ones it never heard of", () => {
		expect(isOpenSubcategory(subcategoryIdFor("PANTRY", "Cans & Jars"))).toBe(
			true,
		);
		expect(isOpenSubcategory(subcategoryIdFor("PANTRY", "World Foods"))).toBe(
			false,
		);
		expect(isOpenSubcategory("PANTRY:made-up")).toBe(false);
	});
});
