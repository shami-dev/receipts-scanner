import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	addedProductsOn,
	movesAddedProduct,
	nameToAdd,
	type ProductChoice,
	productCalled,
	productsBeforeTyping,
	questionChoices,
	searchProducts,
} from "~/lib/product-search";
import { createReceiptDraft, setItemProduct } from "~/lib/receipt-draft";

const FINGER_LIMES: ProductChoice = {
	name: "Finger limes",
	category: "PRODUCE",
	subcategory: "Fresh Fruit",
};

const line: ExtractedReceiptItem = {
	rawName: "BANANA IMPORTADA",
	category: "PRODUCE",
	subcategory: "Fresh Fruit",
	productType: "Bananas",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 100,
	grossPriceCents: 100,
	discountCents: 0,
	totalPriceCents: 100,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
};

const draftOf = (...items: Partial<ExtractedReceiptItem>[]) =>
	createReceiptDraft({
		store: { name: "LOJA", address: null },
		receipt: {
			transactionDate: "2026-12-20T12:00:00.000Z",
			totalPaidCents: items.length * 100,
			currency: "EUR",
			items: items.map((item) => ({ ...line, ...item })),
		},
	});

const entryOf = (item: Partial<ExtractedReceiptItem>) => draftOf(item).items[0];

const namesFor = (text: string, added: ProductChoice[] = []) =>
	searchProducts(text, added).map(({ name }) => name);

describe("searchProducts", () => {
	it.each([
		["apples", "Apples"],
		["APPLE", "Apples"],
		["manzana", "Apples"],
		["maca", "Apples"],
		["maçãs", "Apples"],
		["leite meio gordo", "Semi-skimmed milk"],
		["leche semidesnatada", "Semi-skimmed milk"],
	])("finds %s first", (text, name) => {
		expect(namesFor(text)[0]).toBe(name);
	});

	it("says which other word it matched, and where the product lives", () => {
		expect(searchProducts("manzana", [])[0]).toEqual({
			name: "Apples",
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
			via: "manzana",
		});
		expect(searchProducts("apples", [])[0].via).toBeUndefined();
	});

	it("shows 6 at most, and none for text that says nothing", () => {
		expect(namesFor("a")).toHaveLength(6);
		expect(namesFor(" & ")).toEqual([]);
		expect(namesFor("")).toEqual([]);
	});

	it("finds the account's own products as well", () => {
		expect(namesFor("finger", [FINGER_LIMES])).toContain("Finger limes");
		expect(namesFor("finger")).not.toContain("Finger limes");
	});

	it("reads past a typo when nothing else is found", () => {
		expect(namesFor("Bannana")).toEqual(["Bananas"]);
	});
});

describe("nameToAdd", () => {
	it("tidies the typed text", () => {
		expect(nameToAdd("  black   garlic ", [])).toBe("Black garlic");
	});

	it("offers nothing for a name there is already, however it is typed", () => {
		expect(nameToAdd("BANANAS", [])).toBeNull();
		expect(nameToAdd("finger LIMES", [FINGER_LIMES])).toBeNull();
	});

	it("offers nothing for text too short to be a name", () => {
		expect(nameToAdd("b", [])).toBeNull();
		expect(nameToAdd("&&", [])).toBeNull();
	});
});

describe("productsBeforeTyping", () => {
	it("starts with what the item is, then what the scan was choosing from", () => {
		const products = productsBeforeTyping(
			entryOf({
				scanPick: { productId: "bananas", choices: ["plantains", "bananas"] },
			}),
		);
		expect(products.map(({ name }) => name).slice(0, 2)).toEqual([
			"Bananas",
			"Plantains",
		]);
		expect(products.length).toBeLessThanOrEqual(4);
	});

	it("has nothing to say about a blank item", () => {
		const blank = { rawName: "", productType: "", subcategory: "" };
		expect(productsBeforeTyping(entryOf(blank))).toEqual([]);
	});
});

describe("productCalled", () => {
	it("knows where a listed or an added product lives", () => {
		const entry = entryOf({ category: "PANTRY", subcategory: "Cans & Jars" });
		expect(productCalled("bananas", entry, [])).toMatchObject({
			name: "Bananas",
			subcategory: "Fresh Fruit",
		});
		expect(productCalled("Finger Limes", entry, [FINGER_LIMES])).toEqual(
			FINGER_LIMES,
		);
	});

	it("puts a new one where the scan suggested", () => {
		const entry = entryOf({
			rawName: "ALHO NEGRO",
			scanPick: {
				productId: null,
				suggested: { name: "Black garlic", subcategoryId: "PANTRY:cans-jars" },
			},
		});
		expect(productCalled("Black garlic", entry, [])).toEqual({
			name: "Black garlic",
			category: "PANTRY",
			subcategory: "Cans & Jars",
		});
	});

	it("puts any other new one with the closest listed product", () => {
		expect(
			productCalled("Smoked garlic", entryOf({ rawName: "XPTO" }), []),
		).toMatchObject({ category: "PRODUCE", subcategory: "Fresh Vegetables" });
	});

	it("leaves the place open when nothing is close", () => {
		expect(
			productCalled("Zzyzx", entryOf({ rawName: "XPTO 0014" }), []),
		).toMatchObject({ subcategory: "" });
	});
});

describe("questionChoices", () => {
	it("asks nothing about an item the scan was sure of", () => {
		const sure = entryOf({ scanPick: { productId: "bananas" } });
		expect(questionChoices(sure, [])).toEqual([]);
		expect(questionChoices(entryOf({}), [])).toEqual([]);
	});
});

describe("an account's own products on a receipt", () => {
	const added = { "PRODUCE:fresh-fruit": ["Finger limes"] };
	const moved = {
		...FINGER_LIMES,
		category: "PANTRY",
		subcategory: "Cans & Jars",
	} as const;

	it("includes the ones it is about to add or has moved", () => {
		let draft = draftOf({}, {});
		expect(addedProductsOn(draft, added)).toEqual([FINGER_LIMES]);
		draft = setItemProduct(draft, 0, moved);
		draft = setItemProduct(draft, 1, { ...FINGER_LIMES, name: "Black garlic" });
		expect(addedProductsOn(draft, added)).toEqual([
			moved,
			{ ...FINGER_LIMES, name: "Black garlic" },
		]);
	});

	it("tells when saving moves one", () => {
		const draft = draftOf({}, {});
		const [there] = setItemProduct(draft, 0, FINGER_LIMES).items;
		expect(movesAddedProduct(there, added)).toBe(false);
		const [elsewhere] = setItemProduct(draft, 0, moved).items;
		expect(movesAddedProduct(elsewhere, added)).toBe(true);
		// A new one has no other place to move from, a listed one never moves.
		expect(movesAddedProduct(elsewhere, {})).toBe(false);
		expect(movesAddedProduct(draft.items[0], added)).toBe(false);
	});
});
