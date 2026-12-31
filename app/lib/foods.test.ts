import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	EVERYDAY_PRODUCTS,
	FOOD_PICTURES,
	foodGroupOf,
	foodKind,
	foodPicture,
	KIND_PRODUCTS,
	PICTURE_PRODUCTS,
	SHORT_NAMES,
	STRIPE_COLORS,
} from "~/lib/foods";
import { LISTED_PRODUCTS } from "~/lib/product-list";
import { ALL_SUBCATEGORIES, subcategoryIdFor } from "~/lib/receipt-taxonomy";

const listedIds: ReadonlySet<string> = new Set(
	LISTED_PRODUCTS.map(({ id }) => id),
);
const words = (lists: Record<string, string>) =>
	Object.values(lists).flatMap((ids) => ids.split(" "));

describe("the products named in foods.ts", () => {
	it.each([
		["pictures", words(PICTURE_PRODUCTS)],
		["kinds", words(KIND_PRODUCTS)],
		["stripes", Object.keys(STRIPE_COLORS)],
		["everyday", EVERYDAY_PRODUCTS.split(" ")],
		["short names", Object.keys(SHORT_NAMES)],
	])("%s: are on the product list, each once", (_, ids) => {
		expect(ids.filter((id) => !listedIds.has(id))).toEqual([]);
		expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
	});

	it("are found by the name the list gives them", () => {
		// `foodKey` turns the name into the id, so an id that isn't its name in
		// lower case would never be found.
		const named = new Set([
			...words(PICTURE_PRODUCTS),
			...words(KIND_PRODUCTS),
		]);
		const lost = LISTED_PRODUCTS.filter(
			({ id, name }) =>
				named.has(id) &&
				PICTURE_PRODUCTS[foodPicture(name, "other")]
					?.split(" ")
					.includes(id) !== true &&
				foodKind(name) === null,
		);
		expect(lost.map(({ id }) => id)).toEqual([]);
	});
});

describe("foodPicture", () => {
	it("has every drawing it can name", () => {
		const sprite = readFileSync("app/assets/pictures/foods.svg", "utf8");
		const drawn = [...sprite.matchAll(/<symbol id="([a-z]+)"/g)].map(
			([, id]) => id,
		);
		expect(drawn).toEqual([...FOOD_PICTURES]);
	});

	it("draws a product by its name, and any other as its group", () => {
		expect(foodPicture("Bananas", "fruit")).toBe("banana");
		expect(foodPicture("Something new", "fruit")).toBe("leaf");
	});
});

describe("foodGroupOf", () => {
	it("gives every subcategory a group, and an unknown one Other", () => {
		const grouped = Object.fromEntries(
			ALL_SUBCATEGORIES.map(({ id, name }) => [name, foodGroupOf(id)]),
		);
		expect(grouped["Fresh Fruit"]).toBe("fruit");
		expect(grouped["Frozen Meat & Fish"]).toBe("meat");
		expect(grouped["Cookies & Biscuits"]).toBe("snacks");
		expect(foodGroupOf(subcategoryIdFor("OTHER", "Not Food"))).toBe(
			"household",
		);
		expect(foodGroupOf(subcategoryIdFor("OTHER", "Other Food"))).toBe("other");
		expect(foodGroupOf("gone")).toBe("other");
	});
});
