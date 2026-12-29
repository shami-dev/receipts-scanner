import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	LISTED_PRODUCTS,
	listedProduct,
	listedProductNamed,
} from "~/lib/product-list";
import {
	CATEGORY_IDS,
	canonicalizeSubcategory,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/** Every id that was ever on the list, one a line. */
const RECORDED_IDS = readFileSync("app/lib/product-list.ids.txt", "utf8")
	.split("\n")
	.filter(Boolean);

describe("the product list", () => {
	it("still has every id it ever had, as saved receipts point at them", () => {
		const gone = RECORDED_IDS.filter((id) => !listedProduct(id));
		expect(gone).toEqual([]);
	});

	it("has every id on record, so that it can't leave unnoticed", () => {
		const recorded = new Set(RECORDED_IDS);
		const missing = LISTED_PRODUCTS.filter(({ id }) => !recorded.has(id));
		expect(missing.map(({ id }) => id)).toEqual([]);
		expect(recorded.size).toBe(RECORDED_IDS.length);
	});

	it("gives each product its own id, with no category in it", () => {
		const ids = LISTED_PRODUCTS.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
		// A colon is how an id from before the list is told apart.
		expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual(
			[],
		);
	});

	it("gives each product its own name, however it is typed", () => {
		const keys = LISTED_PRODUCTS.map(({ name }) => subcategoryKey(name));
		expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
		expect(keys).not.toContain("");
	});

	it("keeps every product in a subcategory that exists, and none empty", () => {
		for (const { name, category, subcategory } of LISTED_PRODUCTS) {
			expect(canonicalizeSubcategory(category, subcategory), name).toBe(
				subcategory,
			);
		}
		for (const category of CATEGORY_IDS) {
			for (const subcategory of SUBCATEGORIES_BY_CATEGORY[category]) {
				const inIt = LISTED_PRODUCTS.filter(
					(product) =>
						product.category === category &&
						product.subcategory === subcategory,
				);
				expect(inIt.length, subcategory).toBeGreaterThan(0);
			}
		}
	});

	it("has 714 products", () => {
		expect(LISTED_PRODUCTS).toHaveLength(714);
	});

	it("knows a product's other words", () => {
		expect(listedProduct("bananas")?.words).toContain("plátano");
	});
});

describe("listedProductNamed", () => {
	it("finds a name however its capitals, accents and spacing are typed", () => {
		for (const typed of ["Padrón peppers", "padron  PEPPERS", "Padron-Peppers"])
			expect(listedProductNamed(typed)?.name).toBe("Padrón peppers");
	});

	it("doesn't take another word for a product as its name", () => {
		expect(listedProductNamed("plátano")).toBeUndefined();
		expect(listedProductNamed("")).toBeUndefined();
	});
});
