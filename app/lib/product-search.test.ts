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
import {
	createReceiptDraft,
	setItemPlace,
	setItemProduct,
} from "~/lib/receipt-draft";
import { missingItemFields } from "~/lib/receipt-draft-validation";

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

	it("doesn't say it when the name has the typed text too", () => {
		// "shiitake seco" starts with it, which only decides the order.
		const dried = searchProducts("shi", []).find(
			({ name }) => name === "Dried shiitake",
		);
		expect(dried).toBeDefined();
		expect(dried?.via).toBeUndefined();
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

	it.each([
		["Bannana", "Bananas"],
		["shitake", "Shiitake mushrooms"],
		["dreid shitake", "Dried shiitake"],
		["cervesa", "Beer"],
		["Icecream", "Ice cream"],
	])("reads past the slip in %s", (text, name) => {
		expect(namesFor(text)[0]).toBe(name);
	});

	it("offers every product the misspelt word is in", () => {
		expect(namesFor("shitake")).toEqual([
			"Shiitake mushrooms",
			"Dried shiitake",
		]);
		expect(namesFor("figner limes", [FINGER_LIMES])).toEqual(["Finger limes"]);
	});

	it("takes a word it knows as it is typed", () => {
		expect(namesFor("cereja")).not.toContain("Beer");
		expect(namesFor("cerveja")).not.toContain("Cherries");
		// Also beside one it doesn't know.
		expect(namesFor("cereja xptoxpto")).toEqual([]);
	});

	it("finds nothing for a product that isn't there", () => {
		expect(namesFor("coconut butter")).toEqual([]);
	});
});

describe("nameToAdd", () => {
	const toAdd = (text: string, added: ProductChoice[] = []) =>
		nameToAdd(text, added, searchProducts(text, added));

	it("tidies the typed text", () => {
		expect(toAdd("  black   garlic ")).toBe("Black garlic");
	});

	it("offers nothing for a name there is already, however it is typed", () => {
		expect(toAdd("BANANAS")).toBeNull();
		expect(toAdd("finger LIMES", [FINGER_LIMES])).toBeNull();
	});

	it("offers nothing for text too short to be a name", () => {
		expect(toAdd("b")).toBeNull();
		expect(toAdd("&&")).toBeNull();
	});

	it.each([
		"Shiitake dried",
		"Dried shitake",
		"Banana",
		// Finds Grapefruit first, then Grapes.
		"Grape",
		"tomato cherry",
		"Icecream",
	])("offers nothing for %j, a listed name spelt another way", (text) => {
		expect(toAdd(text)).toBeNull();
	});

	it("still offers a name that only shares words with a listed one", () => {
		expect(toAdd("Coconut butter")).toBe("Coconut butter");
		expect(toAdd("Red apples")).toBe("Red apples");
		// It has Milk chocolate's words, but finds Flavoured milk first.
		expect(toAdd("Chocolate milk")).toBe("Chocolate milk");
	});

	it("doesn't let a misspelt product of the account's own block the right one", () => {
		const misspelt = { ...FINGER_LIMES, name: "Figner limes" };
		expect(toAdd("Finger limes", [misspelt])).toBe("Finger limes");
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

	it("leaves the place of any other new one open, and asks for it", () => {
		const draft = draftOf({
			rawName: "CREME DE COCO",
			scanPick: {
				productId: "plant-based-cream",
				choices: ["plant-based-cream", "coconut-milk"],
			},
		});
		// Not with Coconuts or Butter, though its name is close to both.
		const added = productCalled("Coconut butter", draft.items[0], []);
		expect(added).toEqual({
			name: "Coconut butter",
			category: "OTHER",
			subcategory: "",
		});
		const [entry] = setItemProduct(draft, 0, added).items;
		expect(missingItemFields(entry)).toEqual(["category"]);
	});

	it("asks once for a new one that is on the receipt twice", () => {
		let draft = draftOf({ rawName: "CREME DE COCO" }, { rawName: "COCO CR" });
		for (const id of [0, 1]) {
			const added = productCalled("Coconut butter", draft.items[id], []);
			draft = setItemProduct(draft, id, added);
		}
		expect(draft.items.flatMap(missingItemFields)).toEqual([
			"category",
			"category",
		]);
		const place = {
			category: "PANTRY",
			subcategory: "Spreads & Jams",
		} as const;
		draft = setItemPlace(draft, 0, place);
		expect(draft.items.map(({ item }) => item.subcategory)).toEqual([
			"Spreads & Jams",
			"Spreads & Jams",
		]);
		expect(draft.items.flatMap(missingItemFields)).toEqual([]);
	});

	it("leaves it open too when the scan suggested another name", () => {
		const entry = entryOf({
			scanPick: {
				productId: null,
				suggested: { name: "Black garlic", subcategoryId: "PANTRY:cans-jars" },
			},
		});
		expect(productCalled("Smoked garlic", entry, []).subcategory).toBe("");
	});
});

describe("questionChoices", () => {
	it("asks nothing about an item the scan was sure of", () => {
		const sure = entryOf({ scanPick: { productId: "bananas" } });
		expect(questionChoices(sure, [])).toEqual([]);
		expect(questionChoices(entryOf({}), [])).toEqual([]);
	});

	it("offers to add what the scan suggests, unless a listed choice is that", () => {
		const namesOffered = (suggested: string, choice = "dried-shiitake") =>
			questionChoices(
				entryOf({
					scanPick: {
						productId: null,
						choices: [choice],
						suggested: { name: suggested },
					},
				}),
				[],
			).map(({ product }) => product.name);
		expect(namesOffered("Dried morels")).toEqual([
			"Dried morels",
			"Dried shiitake",
		]);
		expect(namesOffered("Shiitake dried")).toEqual(["Dried shiitake"]);
		// The same words, but another product.
		expect(namesOffered("Chocolate milk", "milk-chocolate")).toEqual([
			"Chocolate milk",
			"Milk chocolate",
		]);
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
