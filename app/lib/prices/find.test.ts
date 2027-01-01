import { describe, expect, it } from "vitest";
import { finderFor } from "./find";
import { findView } from "./find-view";
import { bookOf, bought, COCONUT_MILK, weighed } from "./fixtures";

const pantry = bought(
	"2026-12-20",
	"Pennywren",
	{ product: "Milk", printed: "LEITE M/GORDO 1L", cents: 99 },
	{ product: "Coconut oil", printed: "AZEITE DE COCO 500ML", cents: 599 },
	{ product: "Egg whites", printed: "CLARAS LIQUIDAS 500G", cents: 349 },
	{ product: "Coffee", printed: "DELTA LOTE CHAVENA 250G", cents: 399 },
	{ product: "Coffee", printed: "COFFEE SICAL 250G", cents: 299 },
	{ product: "Bread", printed: "PAO DE FORMA", cents: 179 },
	weighed("Apples", "MACA GALA", 800, 199),
);
const book = bookOf(...COCONUT_MILK, pantry);
const finder = finderFor(book);
const namesFor = (query: string) =>
	finder.find(query).hits.map(({ thing }) => thing.name);

describe("finding a product", () => {
	it("is by the start of its words, its own name first", () => {
		expect(namesFor("coco")).toEqual(["Coconut milk", "Coconut oil"]);
		expect(namesFor("milk")[0]).toBe("Milk");
		expect(namesFor("milk coconut")).toEqual(["Coconut milk"]);
		expect(finder.find("Coconut Milk").isExact).toBe(true);
		expect(namesFor("ilk")).toEqual([]);
	});

	it("is by what a receipt prints, in any spelling", () => {
		expect(namesFor("clara")).toEqual(["Egg whites"]);
		expect(namesFor("chávena")).toEqual(["Coffee"]);
		expect(namesFor("pão")).toEqual(["Bread"]);
	});

	it("is by what else people call it, and by its category", () => {
		expect(namesFor("huevos claras")).toEqual(["Egg whites"]);
		expect(namesFor("dairy")).toEqual(
			expect.arrayContaining(["Milk", "Egg whites"]),
		);
	});

	it("keeps only the brand that was typed", () => {
		const [{ articles }] = finder.find("delta").hits;
		expect(articles.map(({ printed }) => printed)).toEqual([
			"DELTA LOTE CHAVENA 250G",
		]);
	});

	it("finds what a store has, and leads to its receipts", () => {
		const { hits, stores } = finder.find("saffron");
		expect(stores).toEqual([{ name: "Saffron", trips: 1 }]);
		expect(hits).toHaveLength(1);
		expect(hits[0].articles.map(({ store }) => store)).toEqual([
			"Saffron",
			"Saffron",
		]);
	});

	it("says which words no receipt prints", () => {
		const { hits, unprinted } = finder.find("aroy-d coconut milk 400ml");
		expect(hits.map(({ thing }) => thing.name)).toEqual(["Coconut milk"]);
		expect(unprinted).toBe("aroy-d");
	});

	it("offers the name a misspelt one is close to", () => {
		const { hits, near } = finder.find("cocnut milk");
		expect(hits).toEqual([]);
		expect(near.map(({ name }) => name)).toEqual(["Coconut milk"]);
		expect(finder.find("xyz")).toMatchObject({ hits: [], near: [] });
	});

	it("offers what is bought most, without enough from rare stores", () => {
		const { title, things } = finder.ideas;
		expect(title).toBe("Bought most");
		expect(things[0].name).toBe("Coconut milk");
	});

	it("offers what only comes from stores gone to now and then", () => {
		const often = Array.from({ length: 30 }, (_, day) =>
			bought(`2026-11-${String(day + 1).padStart(2, "0")}`, "Pennywren", {
				product: "Milk",
				printed: "MILK 1L",
				cents: 90 + day,
			}),
		);
		const rare = bought(
			"2026-12-02",
			"Lantern",
			{ product: "Egg whites", printed: "EGG WHITES 500G", cents: 349 },
			{ product: "Coconut milk", printed: "COCONUT MILK 1L", cents: 379 },
			{ product: "Coconut oil", printed: "COCONUT OIL 500ML", cents: 599 },
			{ product: "Coffee", printed: "COFFEE 250G", cents: 399 },
		);
		const { title, things } = finderFor(bookOf(...often, rare)).ideas;
		expect(title).toBe("From stores you rarely visit");
		expect(things).toHaveLength(4);
	});
});

describe("what the search shows", () => {
	const viewOf = (text: string, item: string | null = null, beside = false) => {
		const view = findView(finder, text, item, beside);
		return view.kind === "found"
			? {
					picked: view.picked?.thing.name ?? null,
					list: view.list.map(({ thing }) => thing.name),
					backTo: view.backTo,
				}
			: view.kind;
	};
	const keyOf = (name: string) =>
		book.things.find((thing) => thing.name === name)?.key ?? null;

	it("is ideas at first, and says when there is nothing", () => {
		expect(viewOf(" ")).toBe("ideas");
		expect(viewOf("xyz")).toBe("nothing");
	});

	it("is the answer at once for a full name, the rest under it", () => {
		expect(viewOf("milk")).toEqual({
			picked: "Milk",
			list: ["Coconut milk"],
			backTo: null,
		});
	});

	it("is a list to pick from, and back to it", () => {
		expect(viewOf("coco")).toEqual({
			picked: null,
			list: ["Coconut milk", "Coconut oil"],
			backTo: null,
		});
		expect(viewOf("coco", keyOf("Coconut oil"))).toEqual({
			picked: "Coconut oil",
			list: [],
			backTo: 2,
		});
	});

	it("always has one open beside the list", () => {
		const list = ["Coconut milk", "Coconut oil"];
		expect(viewOf("coco", null, true)).toEqual({
			picked: "Coconut milk",
			list,
			backTo: null,
		});
		expect(viewOf("coco", keyOf("Coconut oil"), true)).toMatchObject({
			picked: "Coconut oil",
			list,
		});
	});
});
