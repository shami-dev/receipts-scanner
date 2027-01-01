import { describe, expect, it } from "vitest";
import {
	bookOf,
	bought,
	COCONUT_MILK,
	type Line,
	thingIn,
	weighed,
} from "./fixtures";

const butter = (printed: string, cents: number, rest = {}): Line => ({
	product: "Butter",
	printed,
	cents,
	...rest,
});

describe("the price book", () => {
	it("keeps the sizes of one product apart, and the stores", () => {
		const { things, stores } = bookOf(...COCONUT_MILK);
		expect(things.map(({ name }) => name)).toEqual(["Coconut milk"]);
		expect(
			things[0].articles.map(({ store, size, unit }) => [store, size, unit]),
		).toEqual([
			["Lantern", 1000, "ml"],
			["Saffron", 250, "ml"],
			["Saffron", 400, "ml"],
			["Lantern", 400, "ml"],
		]);
		expect(stores).toEqual([
			{ name: "Lantern", trips: 2 },
			{ name: "Saffron", trips: 1 },
		]);
	});

	it("has the full price and what was paid", () => {
		const book = bookOf(
			bought(
				"2026-12-01",
				"Lantern",
				butter("BUTTER 250G", 538, {
					quantity: 2,
					unitPriceCents: 299,
					discountCents: 60,
				}),
			),
		);
		const [{ purchases }] = thingIn(book, "Butter").articles;
		expect(purchases).toMatchObject([{ full: 299, paid: 269, isOffer: true }]);
	});

	it("knows a bottle again when its zero was read as a letter", () => {
		const water = (printed: string): Line => ({
			product: "Still water",
			printed,
			cents: 23,
		});
		const book = bookOf(
			bought("2026-11-23", "Lantern", water("WATER M.0.50L")),
			bought("2026-12-14", "Lantern", water("WATER M.O.50L")),
		);
		const { articles } = thingIn(book, "Still water");
		expect(articles).toMatchObject([{ size: 500, unit: "ml" }]);
		expect(articles[0].purchases).toHaveLength(2);
	});

	it("counts a receipt saved twice once", () => {
		const trip = () =>
			bought("2026-12-01", "Lantern", butter("BUTTER 250G", 299));
		const book = bookOf(trip(), { ...trip(), id: "copy" });
		expect(thingIn(book, "Butter").articles[0].purchases).toHaveLength(1);
		expect(book.stores).toEqual([{ name: "Lantern", trips: 1 }]);
	});

	it("leaves out what was taken back or free", () => {
		const book = bookOf(
			bought(
				"2026-12-01",
				"Lantern",
				butter("BUTTER 250G", 0),
				butter("BUTTER 125G", -199),
			),
		);
		expect(book.things).toEqual([]);
	});

	it("takes the price per kilo from the receipt, not from a rounded total", () => {
		const book = bookOf(
			bought("2026-12-01", "Lantern", weighed("Bananas", "BANANA", 135, 129)),
		);
		const [banana] = thingIn(book, "Bananas").articles;
		expect(banana).toMatchObject({ isLoose: true, size: null });
		expect(banana.purchases).toMatchObject([{ full: 129, weight: 135 }]);
	});

	it("tells kinds of one product apart by their printed names", () => {
		const book = bookOf(
			bought(
				"2026-12-01",
				"Lantern",
				weighed("Tomatoes", "TOMATE CHUCHA", 500, 199),
				weighed("Tomatoes", "TOMATE RAMA", 500, 249),
				weighed("Tomatoes", "TOMATE", 500, 149),
			),
		);
		expect(book.things.map(({ name }) => name)).toEqual([
			"Plum tomatoes",
			"Tomatoes",
			"Vine tomatoes",
		]);
	});

	it("marks two prices for one name on one day, and a pack nobody weighed", () => {
		const book = bookOf(
			bought(
				"2026-12-01",
				"Lantern",
				butter("BUTTER", 199),
				butter("BUTTER", 319),
				{
					product: "Cheese",
					printed: "QUEIJO KG",
					cents: 412,
				},
			),
		);
		expect(thingIn(book, "Butter").articles).toMatchObject([
			{ isMixedUp: true, isUnweighed: false },
		]);
		expect(thingIn(book, "Cheese").articles).toMatchObject([
			{ isMixedUp: false, isUnweighed: true },
		]);
	});

	it("reads two packs on one line as two", () => {
		const day = (date: string, cents: number) =>
			bought(date, "Lantern", butter("BUTTER 250G", cents));
		const book = bookOf(
			day("2026-10-01", 299),
			day("2026-11-01", 598),
			day("2026-12-01", 299),
		);
		expect(
			thingIn(book, "Butter").articles[0].purchases.map(({ full }) => full),
		).toEqual([299, 299, 299]);
	});

	it("knows an offer whose receipt doesn't say so by one that does", () => {
		const book = bookOf(
			bought(
				"2026-12-01",
				"Lantern",
				butter("BUTTER 250G", 239, { unitPriceCents: 299, discountCents: 60 }),
			),
			bought("2026-12-09", "Lantern", butter("BUTTER 250G", 239)),
		);
		expect(thingIn(book, "Butter").articles[0].purchases).toMatchObject([
			{ full: 299, paid: 239 },
			{ full: 299, paid: 239, isOffer: true },
		]);
	});
});
