import { describe, expect, it } from "vitest";
import {
	categoryPicks,
	type ReceiptsSearch,
	readReceiptsSearch,
	receiptsMatcher,
	type SearchRow,
	searchReceipts,
} from "~/lib/receipts-search";

function search(query: string): ReceiptsSearch {
	const found = readReceiptsSearch(new URLSearchParams(query));
	if (found === null) throw new Error(`"${query}" holds no search`);
	return found;
}

let nextId = 0;
function row(overrides: Partial<SearchRow> = {}): SearchRow {
	nextId += 1;
	return {
		itemId: `item-${nextId}`,
		receiptId: "r1",
		transactionDate: new Date("2026-08-20"),
		totalPaidCents: 2000,
		totalPriceCents: 100,
		storeName: "LIDL",
		storeAddress: null,
		rawName: "LEITE M/GORDO 1L",
		productTypeId: "pt-milk",
		productTypeName: "Semi-Skimmed Milk",
		subcategoryId: "DAIRY:milk-cream",
		categoryId: "DAIRY",
		...overrides,
	};
}

/** What `q` makes of one item bought in one store. */
function match(q: string, overrides: Partial<SearchRow> = {}) {
	const item = row(overrides);
	return receiptsMatcher(search(`q=${encodeURIComponent(q)}`))(item, item);
}

describe("readReceiptsSearch", () => {
	it("holds nothing without words or a filter", () => {
		for (const query of ["", "q=", "q=+-+", "range=all-time&chain=LIDL"])
			expect(readReceiptsSearch(new URLSearchParams(query))).toBeNull();
	});

	it("ignores a category or subcategory that isn't on the list", () => {
		expect(
			readReceiptsSearch(new URLSearchParams("category=TOYS&subcategory=x")),
		).toBeNull();
		expect(
			search("category=DAIRY&subcategory=DAIRY%3Aeggs&q=ovos"),
		).toMatchObject({
			words: ["ovos"],
			categoryId: "DAIRY",
			subcategoryId: "DAIRY:eggs",
		});
	});
});

describe("receiptsMatcher", () => {
	it.each([
		"milk",
		"mil",
		"leite",
		"LEITE gordo",
		"semi skimmed",
		"semiskimmed",
	])("finds an item by its product type or printed name: %s", (q) => {
		expect(match(q)).toEqual({ item: true, store: false });
	});

	it("ignores accents either way round", () => {
		expect(match("pao", { rawName: "PÃO DE FORMA" }).item).toBe(true);
		expect(match("pão", { rawName: "PAO DE FORMA" }).item).toBe(true);
	});

	it("takes a singular for its plural and the other way round", () => {
		const item = (productTypeName: string) => ({
			productTypeName,
			rawName: "",
		});
		expect(match("bananas", item("Banana")).item).toBe(true);
		expect(match("banana", item("Bananas")).item).toBe(true);
		expect(match("strawberry", item("Strawberries")).item).toBe(true);
		expect(match("tomatoes", item("Tomato")).item).toBe(true);
		// Only that word, not everything that starts like its singular.
		expect(match("peas", item("Peanuts")).item).toBe(false);
	});

	it("doesn't find the middle of a word", () => {
		expect(match("tea", { productTypeName: "Steak" }).item).toBe(false);
		expect(match("chá", { storeName: "AUCHAN" })).toEqual({
			item: false,
			store: false,
		});
	});

	it("takes the words from the store and the item together", () => {
		const bought = { storeName: "CONTINENTE BOM DIA" };
		expect(match("milk continente", bought)).toEqual({
			item: true,
			store: false,
		});
		expect(match("milk lidl", bought).item).toBe(false);
		expect(match("eggs continente", bought).item).toBe(false);
	});

	it("finds a store by its chain, branch or old name, without its items", () => {
		const office = "R Actor António Silva,N7,1649-033 Lisboa";
		const byStore = { item: false, store: true };
		expect(match("Contin", { storeName: "CONTINENTE" })).toEqual(byStore);
		expect(
			match("pingo doce", { storeName: "BOAVISTA", storeAddress: office }),
		).toEqual(byStore);
		expect(
			match("minipreco sao", { storeName: "MINIPREÇO - SÃO BENTO" }),
		).toEqual(byStore);
		for (const q of ["wells", "well's"])
			expect(match(q, { storeName: "WELL'S BOAVISTA" })).toEqual(byStore);
		expect(match("eleclerc", { storeName: "E.LECLERC" })).toEqual(byStore);
		for (const q of ["jumbo", "auchan"])
			expect(match(q, { storeName: "JUMBO CASCAIS" })).toEqual(byStore);
		expect(match("continente colombo", { storeName: "CONTINENTE" })).toEqual({
			item: false,
			store: false,
		});
	});

	it("still finds an item that has the store's words itself", () => {
		expect(
			match("doce", { storeName: "PINGO DOCE", rawName: "DOCE MORANGO" }),
		).toEqual({ item: true, store: true });
	});

	it("looks for items once a category is picked, whatever the store", () => {
		const milk = row({ storeName: "CONTINENTE" });
		const matches = receiptsMatcher(search("q=continente&category=DAIRY"));
		expect(matches(milk, milk)).toEqual({ item: true, store: false });
		const bread = row({ storeName: "CONTINENTE", categoryId: "BAKERY" });
		expect(matches(bread, bread)).toEqual({ item: false, store: false });
	});

	it("filters by subcategory and by product type", () => {
		const milk = row();
		const eggs = row({ subcategoryId: "DAIRY:eggs", productTypeId: "pt-eggs" });
		for (const query of ["subcategory=DAIRY%3Aeggs", "productType=pt-eggs"]) {
			const matches = receiptsMatcher(search(query));
			expect(matches(eggs, eggs).item).toBe(true);
			expect(matches(milk, milk).item).toBe(false);
		}
	});
});

describe("searchReceipts", () => {
	it("adds up the items found, by month", () => {
		const july = new Date("2026-07-05");
		const rows = [
			row({ itemId: "a", totalPriceCents: 120 }),
			row({ itemId: "b", totalPriceCents: 80 }),
			row({ itemId: "c", rawName: "PAO", productTypeName: "Bread" }),
			row({
				itemId: "d",
				receiptId: "r2",
				transactionDate: july,
				totalPriceCents: 99,
			}),
		];
		const results = searchReceipts(rows, search("q=milk"));
		expect(results.receiptIds).toEqual(["r1", "r2"]);
		expect(results.itemIds.get("r1")).toEqual(["a", "b"]);
		expect(results).toMatchObject({
			counts: "items",
			itemCount: 3,
			totalCents: 299,
			months: [
				{ monthKey: "2026-08", count: 2, totalCents: 200 },
				{ monthKey: "2026-07", count: 1, totalCents: 99 },
			],
		});
	});

	it("adds up whole receipts, each once, when a store was found", () => {
		const rows = [
			row(),
			row(),
			row({ receiptId: "r2", totalPaidCents: 500, storeName: "ALDI" }),
		];
		const results = searchReceipts(rows, search("q=lidl"));
		expect(results.itemIds.size).toBe(0);
		expect(results).toMatchObject({
			receiptIds: ["r1"],
			counts: "receipts",
			totalCents: 2000,
			months: [{ monthKey: "2026-08", count: 1, totalCents: 2000 }],
		});
	});

	it("finds nothing without failing", () => {
		expect(searchReceipts([row()], search("q=zzz"))).toMatchObject({
			receiptIds: [],
			itemCount: 0,
			totalCents: 0,
			months: [],
		});
	});
});

describe("categoryPicks", () => {
	const bought = [
		{ categoryId: "PRODUCE", subcategoryId: "PRODUCE:fresh-fruit" },
		{ categoryId: "DAIRY", subcategoryId: "DAIRY:milk-cream" },
	];
	const names = (q: string) =>
		categoryPicks(search(q), bought).map((pick) => `${pick.kind} ${pick.name}`);

	it("offers what the text names, categories first, out of those bought", () => {
		expect(names("q=fruit")).toEqual([
			"category Fruit & Vegetables",
			"subcategory Fresh Fruit",
		]);
		expect(names("q=cream")).toEqual(["subcategory Milk & Cream"]);
		expect(names("q=bakery")).toEqual([]);
	});

	it("offers nothing for one letter, or with a filter on already", () => {
		expect(names("q=f")).toEqual([]);
		expect(names("q=fruit&category=PRODUCE")).toEqual([]);
	});
});
