import { describe, expect, it } from "vitest";
import { type Answer, answerFor, canCheck, checkPrice } from "./answer";
import {
	boughtTexts,
	foundRow,
	packText,
	priceRange,
	readCents,
	readFound,
	readSize,
	receiptCount,
	storesTitle,
	storeTexts,
	usualSize,
	verdictText,
	whereText,
} from "./answer-words";
import {
	bookOf,
	bought,
	COCONUT_MILK,
	type Line,
	TODAY,
	thingIn,
	weighed,
} from "./fixtures";
import { sizeText } from "./rates";
import type { PriceBook } from "./types";

const answerIn = (book: PriceBook, name: string): Answer =>
	answerFor(book, thingIn(book, name));
const whereIn = (answer: Answer): string => {
	const { before, store = "", after = "" } = whereText(answer);
	return `${before} ${store}${after}`.trim().replaceAll("\u00a0", " ");
};
/** With the spaces that keep a size on one line read as plain ones. */
const plain = <T>(value: T): T =>
	JSON.parse(JSON.stringify(value).replaceAll("\u00a0", " "));

const eggWhites = (cents: number, grams = 500): Line => ({
	product: "Egg whites",
	printed: `CLARAS LIQUIDAS ${grams}G`,
	cents,
});

describe("one product in several sizes", () => {
	const book = bookOf(...COCONUT_MILK);
	const answer = answerIn(book, "Coconut milk");

	it("is compared by the litre", () => {
		expect(priceRange(answer)).toEqual({ range: "3.79–6.36", unit: "a litre" });
		expect(whereIn(answer)).toBe("Cheapest at Lantern, in the 1 l pack");
		expect(plain(foundRow(book, answer.thing, answer.thing.articles))).toEqual({
			name: "Coconut milk",
			detail: "Cheapest at Lantern",
			price: "3.79–6.36",
			unit: "/l",
		});
	});

	it("stands on the shelf smallest first, the best one marked", () => {
		expect(
			answer.packs
				.map(packText)
				.map(({ size, price, rate }) => [plain(size), price, rate]),
		).toEqual([
			["250 ml", "1.59", "6.36/l"],
			["400 ml", "1.79–2.49", "4.48/l"],
			["1 l", "3.79", "3.79/l"],
		]);
		expect(answer.packs.map(({ isBest }) => isBest)).toEqual([
			false,
			false,
			true,
		]);
		const heights = answer.packs.map(({ height }) => height);
		expect(heights).toEqual([...heights].sort((a, b) => a - b));
		expect(heights[2]).toBe(1);
	});

	it("lists the stores cheapest first, and fades all but one size on asking", () => {
		expect(storesTitle(answer, undefined, 2)).toBe("2 stores, cheapest first");
		expect(
			plain(storeTexts(answer, null, TODAY)).map(({ store, place, offers }) => [
				store,
				place,
				...offers.map(({ size, day, price }) => `${size} ${day} ${price}`),
			]),
		).toEqual([
			["Lantern", "5 Dec", "1 l  3.79", "400 ml 28 Oct 1.79"],
			["Saffron", "14 Nov", "400 ml  2.49", "250 ml  1.59"],
		]);
		const held = answer.packs[1];
		expect(plain(storesTitle(answer, held, 2))).toBe("400 ml in 2 stores");
		expect(
			storeTexts(answer, held.key, TODAY).map(({ store, isFaded, offers }) => [
				store,
				isFaded,
				...offers.map((offer) => [offer.price, offer.isFaded, offer.isBest]),
			]),
		).toEqual([
			["Lantern", false, ["3.79", true, false], ["1.79", false, true]],
			["Saffron", false, ["2.49", false, false], ["1.59", true, false]],
		]);
		const small = storeTexts(answer, answer.packs[0].key, TODAY);
		expect(small.map(({ isFaded }) => isFaded)).toEqual([true, false]);
		// Only one store has it, so it isn't cheaper there than elsewhere.
		expect(
			small.flatMap(({ offers }) => offers.filter(({ isBest }) => isBest)),
		).toEqual([]);
	});

	it("leads to its receipts, latest first", () => {
		expect(receiptCount(answer, null)).toBe(3);
		expect(receiptCount(answer, "400ml")).toBe(2);
		expect(
			plain(boughtTexts(answer, "400ml", TODAY)).map(
				({ day, detail, price }) => [day, detail, price],
			),
		).toEqual([
			["14 Nov", "Saffron · 400 ml", "2.49"],
			["28 Oct", "Lantern · 400 ml", "1.79"],
		]);
	});
});

describe("one size", () => {
	it("is its own price, and where it is less", () => {
		const book = bookOf(
			bought("2026-11-01", "Lantern", eggWhites(349)),
			bought("2026-12-01", "Saffron", eggWhites(429)),
		);
		const answer = answerIn(book, "Egg whites");
		expect(plain(priceRange(answer))).toEqual({
			range: "3.49–4.29",
			unit: "for 500 g",
		});
		expect(whereIn(answer)).toBe("Cheapest at Lantern");
	});

	it("is about the same when nearly so", () => {
		const book = bookOf(
			bought("2026-11-01", "Lantern", eggWhites(349)),
			bought("2026-12-01", "Saffron", eggWhites(359)),
		);
		expect(whereIn(answerIn(book, "Egg whites"))).toBe(
			"About the same in both stores",
		);
	});

	it("has nothing to compare with in one store", () => {
		const recent = bookOf(bought("2026-12-01", "Lantern", eggWhites(349)));
		expect(whereIn(answerIn(recent, "Egg whites"))).toBe(
			"Only bought at Lantern",
		);
		const old = bookOf(bought("2025-11-01", "Lantern", eggWhites(349)));
		expect(whereIn(answerIn(old, "Egg whites"))).toBe(
			"Only bought at Lantern, over a year ago",
		);
	});

	it("leaves out prices over a year old while there are newer ones", () => {
		const book = bookOf(
			bought("2025-11-01", "Saffron", eggWhites(199)),
			bought("2026-12-01", "Lantern", eggWhites(349)),
		);
		const answer = answerIn(book, "Egg whites");
		expect(priceRange(answer).range).toBe("3.49");
		expect(answer.stores.map(({ store }) => store)).toEqual([
			"Lantern",
			"Saffron",
		]);
		expect(plain(storeTexts(answer, null, TODAY))[1].place).toBe("1 Nov 2025");
	});

	it("finds a pack printed without its size by its price", () => {
		const book = bookOf(
			bought("2026-11-01", "Lantern", eggWhites(349)),
			bought("2026-12-01", "Lantern", {
				...eggWhites(349),
				printed: "CLARAS",
			}),
		);
		const answer = answerIn(book, "Egg whites");
		expect(answer.counted).toHaveLength(1);
		expect(answer.counted[0].purchases).toHaveLength(2);
	});
});

describe("what can't be compared", () => {
	const coffee = (printed: string, cents: number): Line => ({
		product: "Coffee",
		printed,
		cents,
	});

	it("is different brands: the least per kilo, and no winner", () => {
		const book = bookOf(
			bought("2026-11-01", "Lantern", coffee("DELTA LOTE 250G", 399)),
			bought("2026-12-01", "Saffron", coffee("SICAL 5 ESTRELAS 250G", 299)),
		);
		const answer = answerIn(book, "Coffee");
		expect(answer.isClear).toBe(false);
		expect(answer.packs.some(({ isBest }) => isBest)).toBe(false);
		expect(whereIn(answer)).toBe(
			"Least per kilo at Saffron, but the brands may differ",
		);
		expect(storeTexts(answer, null, TODAY)[0].offers[0].printed).toBe(
			"SICAL 5 ESTRELAS 250G",
		);
	});

	it("is brands without sizes, or a name without one", () => {
		const brands = bookOf(
			bought("2026-11-01", "Lantern", coffee("DELTA", 399)),
			bought("2026-12-01", "Saffron", coffee("SICAL", 299)),
		);
		expect(whereIn(answerIn(brands, "Coffee"))).toBe(
			"Different brands or kinds, so they aren’t compared",
		);
		const sizes = bookOf(
			bought("2026-11-01", "Lantern", coffee("DELTA", 399)),
			bought("2026-12-01", "Saffron", coffee("DELTA", 299)),
		);
		const answer = answerIn(sizes, "Coffee");
		expect(whereIn(answer)).toBe(
			"The size isn’t on the receipts, so stores can’t be compared",
		);
		expect(priceRange(answer)).toEqual({ range: "2.99–3.99", unit: "each" });
	});

	it("is fruit in packs nobody weighed", () => {
		const grapes = { product: "Grapes", printed: "UVAS KG", cents: 312 };
		const book = bookOf(
			bought("2026-11-01", "Lantern", grapes),
			bought("2026-12-01", "Saffron", { ...grapes, cents: 250 }),
		);
		const answer = answerIn(book, "Grapes");
		expect(whereIn(answer)).toBe(
			"The weight isn’t on the receipts, so stores can’t be compared",
		);
		expect(canCheck(answer)).toBe(false);
	});
});

describe("the price in front of you", () => {
	const answer = answerIn(bookOf(...COCONUT_MILK), "Coconut milk");
	const check = (price: string, size: string, of = answer) => {
		const found = readFound(of, price, size);
		const verdict = checkPrice(of, found);
		return verdict && plain(verdictText(of, verdict, found, TODAY));
	};

	it("is held against the same size first", () => {
		expect(check("2,19", "400 ml")).toEqual({
			tone: "higher",
			sign: "+22%",
			title: "0.40 cheaper elsewhere",
			text: "1.79 at Lantern, 28 Oct",
			more: "Per litre, the 1 l pack at Lantern costs 31% less",
		});
		expect(check("1.79", "400 ml")).toMatchObject({
			tone: "same",
			title: "Same as the cheapest 400 ml",
		});
	});

	it("is held against any size when that one is new", () => {
		expect(check("2.50", "500 ml")).toMatchObject({
			tone: "higher",
			text: "3.79/l at Lantern, 5 Dec",
		});
		expect(check("1.50", "500 ml")).toMatchObject({
			tone: "lower",
			title: "Cheapest yet",
			more: "",
		});
	});

	it("says nothing until there is a price and a size", () => {
		expect(check("", "400 ml")).toBeNull();
		expect(check("2.19", "")).toBeNull();
	});

	it("is a kilo's for what is sold loose", () => {
		const bananas = answerIn(
			bookOf(
				bought("2026-12-01", "Lantern", weighed("Bananas", "BANANA", 900, 129)),
			),
			"Bananas",
		);
		expect(usualSize(bananas, undefined)).toBe("1 kg");
		expect(check("1.49", "1 kg", bananas)).toMatchObject({
			title: "0.20/kg cheaper elsewhere",
			text: "1.29/kg at Lantern, 1 Dec",
		});
	});

	it("is a bag's for a kilo that is sold in one too", () => {
		const potatoes = answerIn(
			bookOf(
				bought(
					"2026-12-01",
					"Lantern",
					{ product: "Potatoes", printed: "BATATA 1KG", cents: 199 },
					weighed("Potatoes", "BATATA", 900, 82),
				),
			),
			"Potatoes",
		);
		const bag = potatoes.packs.find(({ size }) => size === 1000);
		const loose = potatoes.packs.find(({ size }) => size === null);
		expect(readFound(potatoes, "1.99", "1 kg", bag).size).toBe(1000);
		expect(readFound(potatoes, "1.99", "1 kg").size).toBe(1000);
		expect(readFound(potatoes, "0.90", "1 kg", loose).size).toBeNull();
	});

	it("is held against the price of one where no size is printed", () => {
		const coffee = (store: string, cents: number) =>
			bought("2026-12-01", store, {
				product: "Coffee",
				printed: "DELTA",
				cents,
			});
		const answer = answerIn(
			bookOf(coffee("Lantern", 399), coffee("Saffron", 299)),
			"Coffee",
		);
		expect(canCheck(answer)).toBe(true);
		expect(check("2.50", usualSize(answer, undefined), answer)).toMatchObject({
			tone: "lower",
			title: "Cheapest yet",
			text: "0.49 less than at Saffron",
		});
	});

	it("reads back any size it writes", () => {
		for (const size of [330, 1000, 1125, 1500, 2272]) {
			expect(readSize(sizeText(size, "ml"), "ml")).toBe(size);
		}
	});

	it("reads what people type", () => {
		expect(["1,79", "€1.79", "2", ",5", "x"].map(readCents)).toEqual([
			179, 179, 200, 50, 0,
		]);
		expect(
			["400 ml", "0,4 l", "400", "40cl", "1.5", ""].map((text) =>
				readSize(text, "ml"),
			),
		).toEqual([400, 400, 400, 400, 1500, 0]);
		expect(readSize("12", "piece")).toBe(12);
	});

	it("starts from the size bought most, or the one held", () => {
		expect(usualSize(answer, answer.packs[0])).toBe("250 ml");
		const often = bookOf(
			...COCONUT_MILK,
			bought("2026-12-12", "Lantern", {
				product: "Coconut milk",
				printed: "COCONUT MILK 1L",
				cents: 379,
			}),
		);
		expect(usualSize(answerIn(often, "Coconut milk"), undefined)).toBe("1 l");
	});
});
