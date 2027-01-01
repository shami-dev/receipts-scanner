import { describe, expect, it } from "vitest";
import { compareStores, findChanges, isClear, stallsOf } from "./compare";
import {
	changesTitle,
	changeText,
	comparedRow,
	goodText,
} from "./compare-words";
import {
	bookOf,
	bought,
	COCONUT_MILK,
	type Line,
	TODAY,
	thingIn,
	weighed,
} from "./fixtures";
import { priceLines } from "./price-line";

const plain = (text: string) => text.replaceAll("\u00a0", " ");
const butter = (printed: string, cents: number): Line => ({
	product: "Butter",
	printed,
	cents,
});

describe("comparing stores", () => {
	it("is done for the same pack only, or fresh food by the kilo", () => {
		const book = bookOf(
			bought(
				"2026-11-20",
				"Lantern",
				weighed("Bananas", "BANANA", 900, 129),
				butter("BUTTER SALTED 250G", 299),
			),
			bought(
				"2026-12-01",
				"Saffron",
				// Any two loose bananas are the same food.
				weighed("Bananas", "BANANA CAT I", 700, 159),
				// Another name, and another size: not the same butter.
				butter("BUTTER 250G", 199),
				butter("BUTTER SALTED 125G", 159),
			),
		);
		const [only, ...others] = compareStores(book);
		expect(others).toEqual([]);
		expect(only).toMatchObject({ thing: { name: "Bananas" }, per: "kg" });
		expect(
			only.stores.map(({ article, rate }) => [article.store, rate]),
		).toEqual([
			["Lantern", 129],
			["Saffron", 159],
		]);
		expect(isClear(only)).toBe(true);
	});

	it("says the size when the product comes in several", () => {
		const [milk] = compareStores(bookOf(...COCONUT_MILK));
		const good = goodText(milk, TODAY);
		expect(plain(good.name)).toBe("Coconut milk, 400 ml");
		expect(good).toMatchObject({ price: "1.79", less: "−28%", month: "Oct" });
		expect(plain(good.says)).toBe(
			"Coconut milk, 400 ml, 1.79 at Lantern on 28 Oct, 28% less than at Saffron",
		);
		expect(comparedRow(milk, false)).toMatchObject({
			detail: "2.49 at Saffron",
			price: "1.79",
		});
	});

	it("takes each store's latest price, and none over a year old", () => {
		const price = (date: string, store: string, cents: number) =>
			bought(date, store, butter("BUTTER 250G", cents));
		const book = bookOf(
			price("2025-10-01", "Larkmoor", 99),
			price("2026-06-01", "Lantern", 199),
			price("2026-11-01", "Lantern", 319),
			price("2026-12-01", "Saffron", 279),
		);
		const [{ stores }] = compareStores(book);
		expect(stores.map(({ article, rate }) => [article.store, rate])).toEqual([
			["Saffron", 279],
			["Lantern", 319],
		]);
	});

	it("puts on a stall only what is clearly cheaper there", () => {
		const day = (date: string, store: string, cents: number[]) =>
			bought(
				date,
				store,
				butter("BUTTER 250G", cents[0]),
				{ product: "Milk", printed: "MILK 1L", cents: cents[1] },
				{ product: "Eggs", printed: "EGGS 12 UN", cents: cents[2] },
			);
		const book = bookOf(
			day("2026-11-20", "Lantern", [199, 89, 249]),
			day("2026-12-01", "Saffron", [299, 92, 189]),
		);
		const comparisons = compareStores(book);
		expect(comparisons).toHaveLength(3);
		expect(
			stallsOf(book, comparisons).map(({ store, goods }) => [
				store,
				goods.map(({ thing }) => thing.name),
			]),
		).toEqual([
			["Saffron", ["Eggs"]],
			["Lantern", ["Butter"]],
		]);
	});
});

describe("what a price did over the year", () => {
	const visits = (...prices: [string, number][]) =>
		prices.map(([date, cents]) =>
			bought(date, "Lantern", butter("BUTTER 250G", cents)),
		);

	it("is told for one store's pack, from the start of the last year", () => {
		const book = bookOf(
			...visits(["2025-09-01", 150], ["2026-02-01", 250], ["2026-12-01", 299]),
		);
		const [change, ...others] = findChanges(book);
		expect(others).toEqual([]);
		expect(changeText(change)).toMatchObject({
			name: "Butter",
			by: "+20%",
			was: "2.50",
			now: "2.99",
			says: "Butter, Lantern, 20% more, from 2.50 to 2.99, since February",
		});
	});

	it("is nothing for a cent, an offer or another store's price", () => {
		const book = bookOf(
			...visits(["2026-02-01", 298]),
			bought("2026-06-01", "Saffron", butter("BUTTER 250G", 199)),
			bought("2026-11-01", "Lantern", {
				...butter("BUTTER 250G", 199),
				unitPriceCents: 299,
				grossPriceCents: 299,
				discountCents: 100,
			}),
		);
		expect(findChanges(book)).toEqual([]);
	});

	it("counts them in words", () => {
		expect([
			changesTitle(3, 5),
			changesTitle(1, 0),
			changesTitle(0, 1),
		]).toEqual(["3 prices up, 5 down", "1 price up", "1 price down"]);
	});

	it("is a line of steps, its first and last price written beside it", () => {
		const book = bookOf(
			...visits(["2026-02-01", 250], ["2026-07-01", 250], ["2026-12-01", 299]),
		);
		const [line] = priceLines(thingIn(book, "Butter"), TODAY);
		expect(line).toMatchObject({
			title: "Lantern",
			change: "+20%",
			start: "1 Feb 2026",
			end: "1 Dec",
			says: "Lantern: 2.50 in February, 2.99 in December",
		});
		expect(line.dots).toHaveLength(3);
		expect(line.marks.map(({ price, side }) => [price, side])).toEqual([
			["2.50", "left"],
			["2.99", "right"],
		]);
	});

	it("is no line from one purchase, or two at one price", () => {
		const one = bookOf(...visits(["2026-12-01", 299]));
		const same = bookOf(...visits(["2026-11-01", 299], ["2026-12-01", 299]));
		for (const book of [one, same]) {
			expect(priceLines(thingIn(book, "Butter"), TODAY)).toEqual([]);
		}
	});
});
