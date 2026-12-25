import { describe, expect, it } from "vitest";
import {
	closeProductType,
	savedProductType,
	searchProductTypes,
	tidyProductType,
} from "~/lib/product-type-match";

describe("closeProductType", () => {
	it.each([
		// Singular and plural, on any word.
		["Banana", "Bananas"],
		["Pea", "Peas"],
		["Tomato", "Tomatoes"],
		["Mangos", "Mangoes"],
		["Peach", "Peaches"],
		["Strawberry", "Strawberries"],
		["Cookie", "Cookies"],
		["Bay Leaf", "Bay Leaves"],
		["Olive", "Olives"],
		["Liquid Egg White", "Liquid Eggs Whites"],
		["red apple", "Red Apples"],
		["Maçã", "Macas"],
		// How the words are joined.
		["Icecream", "Ice Cream"],
		["Mac and Cheese", "Mac & Cheese"],
		// A small typo, and one beside a plural.
		["Yogurt", "Yoghurt"],
		["Brocoli", "Broccoli"],
		["Lemmon", "Lemon"],
		["Avacado", "Avocado"],
		["Diary Spread", "Dairy Spread"],
		["Bannana", "Bananas"],
		["Flavoured Water", "Flavored Water"],
	])("takes %j and %j for one name, either way round", (a, b) => {
		expect(closeProductType(a, [b])).toBe(b);
		expect(closeProductType(b, [a])).toBe(a);
	});

	it.each([
		["Red Apples", "Green Apples"],
		["Milk", "Oat Milk"],
		["Whole Milk", "Milk"],
		["Milk Chocolate", "Chocolate Milk"],
		["Salted Butter", "Unsalted Butter"],
		["Skimmed Milk", "Semi-Skimmed Milk"],
		["Vitamin C", "Vitamin D"],
		["Vitamin B6", "Vitamin B12"],
		["Flour Type 55", "Flour Type 65"],
		["Multipack 1 2", "Multipack 12"],
		["Pears", "Peas"],
		["Butter", "Batter"],
		["Sliced Ham", "Spiced Ham"],
		["Roasted Nuts", "Toasted Nuts"],
		["Lemons", "Melons"],
		["Beans", "Beets"],
		["Limes", "Lemons"],
		["Coca", "Cocoa"],
		// Two slips are two too many.
		["Brocoli Yogurt", "Broccoli Yoghurt"],
	])("keeps %j and %j apart", (a, b) => {
		expect(closeProductType(a, [b])).toBeUndefined();
		expect(closeProductType(b, [a])).toBeUndefined();
	});

	it("says nothing about a name that is saved already", () => {
		expect(closeProductType("Banana", ["Bananas", "Banana"])).toBeUndefined();
		expect(closeProductType("MAÇÃS", ["Macas", "Maçã"])).toBeUndefined();
	});

	it("says nothing about a blank name", () => {
		expect(closeProductType("", ["Bananas"])).toBeUndefined();
		expect(closeProductType(" - ", ["Bananas", "…"])).toBeUndefined();
	});

	it("prefers a plural to a typo", () => {
		expect(closeProductType("Yogurt", ["Yoghurt", "Yogurts"])).toBe("Yogurts");
	});
});

describe("savedProductType", () => {
	it("finds the saved spelling Save would file the name under", () => {
		expect(savedProductType("ice-cream", ["Ice Cream"])).toBe("Ice Cream");
		expect(savedProductType("Banana", ["Bananas"])).toBeUndefined();
		expect(savedProductType("", ["…"])).toBeUndefined();
	});
});

describe("searchProductTypes", () => {
	const fruit = ["Lemons", "Bananas", "Apples", "Figs", "Baby Bananas"];

	it("puts the closest saved name first and offers to add the typed one", () => {
		expect(searchProductTypes(" Banana ", fruit)).toEqual({
			names: ["Bananas", "Baby Bananas"],
			add: "Banana",
			sure: true,
		});
		expect(searchProductTypes("Bannana", fruit)).toEqual({
			names: ["Bananas"],
			add: "Bannana",
			sure: true,
		});
	});

	it("offers nothing to add for a name on the list, however it is typed", () => {
		expect(searchProductTypes("BANANAS", fruit)).toEqual({
			names: ["Bananas", "Baby Bananas"],
			add: null,
			sure: true,
		});
	});

	it("finishes the word being typed, before names that only contain it", () => {
		expect(searchProductTypes("Le", fruit)).toMatchObject({
			names: ["Lemons", "Apples"],
			sure: false,
		});
	});

	it("doesn't let Enter swap a whole name for a longer one", () => {
		const search = searchProductTypes("Cream", ["Sour Cream", "Cream Cheese"]);
		expect(search.names).toEqual(["Cream Cheese", "Sour Cream"]);
		expect(search.add).toBe("Cream");
		expect(search.sure).toBe(false);
		expect(searchProductTypes("Grape", ["Grapefruit"])).toEqual({
			names: ["Grapefruit"],
			add: "Grape",
			sure: false,
		});
	});

	it("offers only the new name when nothing matches", () => {
		expect(searchProductTypes("Dragon  Fruit", fruit)).toEqual({
			names: [],
			add: "Dragon Fruit",
			sure: true,
		});
	});

	it("offers nothing for text with no letters in it", () => {
		expect(searchProductTypes(" & ", fruit)).toMatchObject({
			names: [],
			add: null,
		});
	});
});

describe("tidyProductType", () => {
	it("drops stray spaces and keeps the capitals", () => {
		expect(tidyProductType("  oat   Milk ")).toBe("oat Milk");
	});
});
