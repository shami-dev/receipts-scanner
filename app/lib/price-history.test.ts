import { describe, expect, it } from "vitest";
import {
	buildPriceHistory,
	type PriceHistoryPurchase,
	rankPriceHistoryBySpend,
	withoutUnweighedPacks,
} from "~/lib/price-history";

function purchase(
	overrides: Partial<PriceHistoryPurchase> & { transactionDate: Date },
): PriceHistoryPurchase {
	return {
		productId: "banana",
		productName: "Bananas",
		productTypeName: "Banana",
		subcategoryId: "PRODUCE:fresh-fruit",
		receiptId: overrides.transactionDate.toISOString(),
		storeName: "LIDL",
		storeAddress: null,
		unit: "kg",
		quantity: 1,
		packSize: null,
		printedUnitPriceCents: null,
		grossPriceCents: 100,
		discountCents: 0,
		loyaltyDiscountCents: 0,
		...overrides,
	};
}

/**
 * Noon on the given day where the server is, as a scanned receipt is saved. A
 * bare `new Date("2026-06-01")` is midnight UTC, which west of UTC is still May.
 */
const d = (day: string) => new Date(`${day}T12:00:00`);

describe("buildPriceHistory", () => {
	it("leaves out a product seen in only one calendar month", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01") }),
			purchase({ transactionDate: d("2026-06-20") }),
		]);
		expect(result).toEqual([]);
	});

	it("keeps a product with purchases in two distinct months", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01") }),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject({
			productId: "banana",
			productName: "Bananas",
			unit: "kg",
		});
	});

	it("never merges two different products, even of the same product type", () => {
		// A 250g bag and a 1kg bag of coffee are different `products` rows
		// (different printed names) under one product type — the bug this
		// guards was grouping by the type and averaging the two together.
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				productId: "coffee-250g",
				productName: "Cafe 250G",
				unit: "pieces",
				grossPriceCents: 250,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				productId: "coffee-250g",
				productName: "Cafe 250G",
				unit: "pieces",
				grossPriceCents: 250,
			}),
			purchase({
				transactionDate: d("2026-06-01"),
				productId: "coffee-1kg",
				productName: "Cafe 1KG",
				unit: "pieces",
				grossPriceCents: 900,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				productId: "coffee-1kg",
				productName: "Cafe 1KG",
				unit: "pieces",
				grossPriceCents: 900,
			}),
		]);
		expect(result).toHaveLength(2);
		const byId = new Map(result.map((r) => [r.productId, r]));
		expect(byId.get("coffee-250g")?.stores[0].points[0].unitPriceCents).toBe(
			250,
		);
		expect(byId.get("coffee-1kg")?.stores[0].points[0].unitPriceCents).toBe(
			900,
		);
	});

	it("splits one product id into separate lines if its purchases disagree on unit", () => {
		// Defensive: a product's unit should never actually vary, but the two are
		// independent facts on the row, and a mixed bucket would silently average
		// a €/kg figure with a €/item one.
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				unit: "kg",
				quantity: 1,
				grossPriceCents: 200,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				unit: "kg",
				quantity: 1,
				grossPriceCents: 200,
			}),
			purchase({
				transactionDate: d("2026-06-01"),
				unit: "pieces",
				quantity: 1,
				grossPriceCents: 50,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				unit: "pieces",
				quantity: 1,
				grossPriceCents: 50,
			}),
		]);
		expect(result).toHaveLength(2);
		expect(result.map((r) => r.unit).sort()).toEqual(["kg", "pieces"]);
	});

	it("never merges a product bought by the kg with the same one bought by the litre", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), unit: "kg" }),
			purchase({ transactionDate: d("2026-07-01"), unit: "kg" }),
			purchase({ transactionDate: d("2026-06-01"), unit: "l" }),
			purchase({ transactionDate: d("2026-07-01"), unit: "l" }),
		]);
		expect(result.map((r) => r.unit).sort()).toEqual(["kg", "l"]);
	});

	it("divides by the printed amount, per kg", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				quantity: 0.5,
				grossPriceCents: 100,
			}),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		expect(result[0].stores[0].points[0]).toMatchObject({
			monthKey: "2026-06",
			unitPriceCents: 200,
		});
	});

	it("means several same-month purchases at one store, not total over total quantity", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-02"), grossPriceCents: 100 }),
			purchase({ transactionDate: d("2026-06-20"), grossPriceCents: 300 }),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		expect(result[0].stores[0].points[0]).toMatchObject({
			monthKey: "2026-06",
			unitPriceCents: 200,
			purchaseCount: 2,
			offerOnly: false,
		});
	});

	it("excludes the loyalty-card slice of a discount from the plotted price, but not a general offer", () => {
		const loyaltyOnly = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 100,
				discountCents: 20,
				loyaltyDiscountCents: 20,
			}),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		// The loyalty discount is added back: nobody without the card pays 80.
		expect(loyaltyOnly[0].stores[0].points[0]).toMatchObject({
			unitPriceCents: 100,
			offerOnly: false,
		});

		const generalOffer = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 100,
				discountCents: 20,
				loyaltyDiscountCents: 0,
			}),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		// Open to everyone, so it lands in the plotted price — flagged as an offer instead.
		expect(generalOffer[0].stores[0].points[0]).toMatchObject({
			unitPriceCents: 80,
			offerOnly: true,
		});
	});

	it("means only the no-offer purchases in a month that has both", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-02"),
				grossPriceCents: 100,
				discountCents: 0,
			}),
			purchase({
				transactionDate: d("2026-06-20"),
				grossPriceCents: 40,
				discountCents: 60,
			}),
			purchase({ transactionDate: d("2026-07-01") }),
		]);
		expect(result[0].stores[0].points[0]).toMatchObject({
			monthKey: "2026-06",
			unitPriceCents: 100,
			purchaseCount: 1,
			offerOnly: false,
		});
	});

	it("makes a hollow, offer-only point when a month has nothing but offers", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 100,
				discountCents: 30,
			}),
			purchase({ transactionDate: d("2026-07-01"), grossPriceCents: 90 }),
		]);
		expect(result[0].stores[0].points[0]).toMatchObject({
			monthKey: "2026-06",
			unitPriceCents: 70,
			offerOnly: true,
		});
	});

	it("keeps months with no purchases out of the series entirely, rather than filling a gap", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01") }),
			purchase({ transactionDate: d("2026-09-01") }),
		]);
		expect(result[0].stores[0].points.map((p) => p.monthKey)).toEqual([
			"2026-06",
			"2026-09",
		]);
	});

	it("folds branches of the same chain onto one store line", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), storeName: "LIDL" }),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "LIDL PORTO",
			}),
		]);
		expect(result[0].stores).toHaveLength(1);
		expect(result[0].stores[0].storeName).toBe("LIDL");
		expect(result[0].stores[0].points).toHaveLength(2);
	});

	it("puts a branch known only by its registered office on its chain's line", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), storeName: "CONTINENTE" }),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "CBD BOM SUCESSO",
				storeAddress: "Rua Joao Mendonca, 505 4464-503 Senhora da Hora",
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "CBD BOM SUCESSO",
				storeAddress: "Rua das Flores 12, 4000-001 Porto",
			}),
		]);
		expect(result[0].stores.map((s) => [s.storeName, s.points.length])).toEqual(
			[
				["CONTINENTE", 2],
				["CBD BOM SUCESSO", 1],
			],
		);
	});

	it("keeps different stores as separate lines, ranked by spend", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				storeName: "MERCADONA",
				grossPriceCents: 500,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "MERCADONA",
				grossPriceCents: 500,
			}),
			purchase({
				transactionDate: d("2026-06-01"),
				storeName: "LIDL",
				grossPriceCents: 100,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "LIDL",
				grossPriceCents: 100,
			}),
		]);
		expect(result[0].stores.map((s) => s.storeName)).toEqual([
			"MERCADONA",
			"LIDL",
		]);
	});

	it("computes the change from the earliest to the latest solid point", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), grossPriceCents: 100 }),
			purchase({ transactionDate: d("2026-07-01"), grossPriceCents: 110 }),
			purchase({ transactionDate: d("2026-08-01"), grossPriceCents: 120 }),
		]);
		expect(result[0].stores[0].changePercent).toBe(20);
	});

	it("reports a price drop as a negative change", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), grossPriceCents: 100 }),
			purchase({ transactionDate: d("2026-07-01"), grossPriceCents: 80 }),
		]);
		expect(result[0].stores[0].changePercent).toBe(-20);
	});

	it("skips offer-only points when picking the change's two ends", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), grossPriceCents: 100 }),
			purchase({
				transactionDate: d("2026-07-01"),
				grossPriceCents: 40,
				discountCents: 60,
			}),
			purchase({ transactionDate: d("2026-08-01"), grossPriceCents: 120 }),
		]);
		expect(result[0].stores[0].changePercent).toBe(20);
	});

	it("has no change figure when every month was offer-only", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 100,
				discountCents: 10,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				grossPriceCents: 100,
				discountCents: 10,
			}),
		]);
		expect(result[0].stores[0].changePercent).toBeNull();
	});

	it("gives each point the range of the purchases behind its mean", () => {
		const result = buildPriceHistory([
			purchase({ transactionDate: d("2026-06-01"), grossPriceCents: 119 }),
			purchase({ transactionDate: d("2026-06-10"), grossPriceCents: 125 }),
			purchase({ transactionDate: d("2026-07-01"), grossPriceCents: 122 }),
		]);
		expect(result[0].stores[0].points[0]).toMatchObject({
			unitPriceCents: 122,
			minUnitPriceCents: 119,
			maxUnitPriceCents: 125,
		});
		expect(result[0].stores[0].points[1]).toMatchObject({
			minUnitPriceCents: 122,
			maxUnitPriceCents: 122,
		});
	});

	it("keeps the card price separate from the plotted in-store price", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 95,
				discountCents: 16,
				loyaltyDiscountCents: 16,
			}),
			purchase({ transactionDate: d("2026-07-01"), grossPriceCents: 95 }),
		]);
		const [june, july] = result[0].stores[0].points;
		expect(june).toMatchObject({
			unitPriceCents: 95,
			offerOnly: false,
			cardUnitPriceCents: 79,
		});
		expect(july.cardUnitPriceCents).toBeNull();
	});

	it("totals purchases and what was actually paid, card discounts off", () => {
		const result = buildPriceHistory([
			purchase({
				transactionDate: d("2026-06-01"),
				grossPriceCents: 100,
				discountCents: 20,
				loyaltyDiscountCents: 10,
			}),
			purchase({
				transactionDate: d("2026-07-01"),
				storeName: "MERCADONA",
				grossPriceCents: 150,
			}),
		]);
		expect(result[0]).toMatchObject({ purchaseCount: 2, spentCents: 230 });
	});
});

describe("printed prices", () => {
	/** A line of `quantity` at `printed`, rounded to the cent as a till does. */
	const weighed = (
		date: string,
		printed: number,
		quantity: number,
		overrides: Partial<PriceHistoryPurchase> = {},
	) =>
		purchase({
			transactionDate: d(date),
			quantity,
			printedUnitPriceCents: printed,
			grossPriceCents: Math.round(printed * quantity),
			...overrides,
		});
	const storeOf = (purchases: PriceHistoryPurchase[]) =>
		buildPriceHistory(purchases)[0].stores[0];

	it("reads an unchanged price per kg as unchanged, whatever was weighed", () => {
		// The totals divide back to 299 and 300, then to 588 and 596.
		const peppers = storeOf([
			weighed("2026-07-01", 299, 0.328),
			weighed("2026-08-01", 299, 0.514),
		]);
		expect(peppers.points.map((p) => p.unitPriceCents)).toEqual([299, 299]);
		expect(peppers.changePercent).toBe(0);
		const garlic = storeOf([
			weighed("2026-07-01", 599, 0.034),
			weighed("2026-08-01", 599, 0.052),
		]);
		expect(garlic.points.map((p) => p.unitPriceCents)).toEqual([599, 599]);
	});

	it("still shows a real change of a cent", () => {
		const { points } = storeOf([
			weighed("2026-07-01", 299, 0.328),
			weighed("2026-08-01", 300, 0.328),
		]);
		expect(points.map((p) => p.unitPriceCents)).toEqual([299, 300]);
	});

	it("accepts a total the till cut off instead of rounding", () => {
		// 299 × 0.514 is 153.69.
		const { points } = storeOf([
			weighed("2026-07-01", 299, 0.514, { grossPriceCents: 153 }),
			weighed("2026-08-01", 299, 0.514),
		]);
		expect(points[0].unitPriceCents).toBe(299);
	});

	it("divides the line out when the printed price doesn't come to its total", () => {
		const { points } = storeOf([
			weighed("2026-07-01", 199, 0.5, { grossPriceCents: 150 }),
			weighed("2026-08-01", 300, 0.5),
		]);
		expect(points[0].unitPriceCents).toBe(300);
	});

	it("gives a card-discounted line the price its store printed elsewhere", () => {
		const { points } = storeOf([
			weighed("2026-07-01", 299, 0.328),
			weighed("2026-08-01", 299, 0.514, {
				printedUnitPriceCents: null,
				discountCents: 30,
				loyaltyDiscountCents: 30,
			}),
		]);
		expect(points.map((p) => p.unitPriceCents)).toEqual([299, 299]);
		// (154 − 30) ÷ 0.514
		expect(points[1].cardUnitPriceCents).toBe(241);
	});

	it("takes the printed price nearest in time, so a rise isn't undone", () => {
		// 0.328 kg comes to 98 cents at either price.
		const { points } = storeOf([
			weighed("2026-07-01", 299, 0.328),
			weighed("2026-08-01", 300, 0.514),
			weighed("2026-08-09", 300, 0.328, {
				printedUnitPriceCents: null,
				discountCents: 10,
				loyaltyDiscountCents: 10,
			}),
		]);
		expect(points.map((p) => p.unitPriceCents)).toEqual([299, 300]);
	});

	it("doesn't lend a price that rounds to another total", () => {
		// 599 × 0.034 is 20.37, not the 21 this line cost.
		const { points } = storeOf([
			weighed("2026-07-01", 599, 0.034),
			weighed("2026-08-01", 620, 0.034, {
				printedUnitPriceCents: null,
				discountCents: 2,
				loyaltyDiscountCents: 2,
			}),
		]);
		expect(points.map((p) => p.unitPriceCents)).toEqual([599, 618]);
	});

	it("doesn't lend a printed price to an offer, or to another store", () => {
		const [product] = buildPriceHistory([
			weighed("2026-07-01", 299, 0.328),
			weighed("2026-08-01", 299, 0.514, {
				printedUnitPriceCents: null,
				grossPriceCents: 200,
				discountCents: 46,
			}),
			weighed("2026-08-02", 299, 0.514, {
				storeName: "ALDI",
				printedUnitPriceCents: null,
			}),
		]);
		const at = (name: string) =>
			product.stores.find((s) => s.storeName === name)?.points.at(-1);
		expect(at("LIDL")).toMatchObject({ unitPriceCents: 300, offerOnly: true });
		expect(at("ALDI")?.unitPriceCents).toBe(300);
	});
});

describe("rankPriceHistoryBySpend", () => {
	it("puts the most spent first, then by name", () => {
		const ranked = rankPriceHistoryBySpend(
			buildPriceHistory([
				purchase({
					transactionDate: d("2026-06-01"),
					productId: "a",
					productName: "PEPINO",
				}),
				purchase({
					transactionDate: d("2026-07-01"),
					productId: "a",
					productName: "PEPINO",
				}),
				purchase({
					transactionDate: d("2026-06-01"),
					productId: "b",
					productName: "BANANA",
				}),
				purchase({
					transactionDate: d("2026-07-01"),
					productId: "b",
					productName: "BANANA",
				}),
				purchase({
					transactionDate: d("2026-07-01"),
					productId: "c",
					productName: "AGUACATE",
					grossPriceCents: 400,
				}),
				purchase({
					transactionDate: d("2026-08-01"),
					productId: "c",
					productName: "AGUACATE",
					grossPriceCents: 400,
				}),
			]),
		);
		expect(ranked.map((h) => h.productName)).toEqual([
			"AGUACATE",
			"BANANA",
			"PEPINO",
		]);
	});
});

describe("packs of varying weight", () => {
	/** Packs of chicken at one store, one receipt per date unless told otherwise. */
	const packs = (
		prices: [iso: string, cents: number][],
		overrides: Partial<PriceHistoryPurchase> = {},
	) =>
		prices.map(([iso, grossPriceCents]) =>
			purchase({
				transactionDate: d(iso),
				productId: "thighs",
				productName: "COXAS DE FRANGO",
				productTypeName: "Chicken thighs",
				subcategoryId: "MEAT_SEAFOOD:fresh-poultry",
				unit: "pieces",
				grossPriceCents,
				...overrides,
			}),
		);
	const rangeOf = (purchases: PriceHistoryPurchase[]) =>
		buildPriceHistory(purchases)[0].stores[0].packRange;

	it("gives fresh packs whose price never settles a range", () => {
		expect(
			rangeOf(
				packs([
					["2026-07-04", 318],
					["2026-09-20", 361],
					["2026-09-02", 294],
				]),
			),
		).toEqual({
			minCents: 294,
			maxCents: 361,
			sizesDiffer: false,
			packCount: 3,
			prices: [
				{ monthKey: "2026-07", unitPriceCents: 318 },
				{ monthKey: "2026-09", unitPriceCents: 294 },
				{ monthKey: "2026-09", unitPriceCents: 361 },
			],
		});
	});

	it("keeps a fixed pack a fixed pack through a price rise", () => {
		expect(
			rangeOf(
				packs([
					["2026-07-04", 240],
					["2026-08-02", 240],
					["2026-09-20", 260],
				]),
			),
		).toBeNull();
	});

	it("counts two packs bought together at one price as a repeat", () => {
		const purchases = packs([
			["2026-07-04", 480],
			["2026-09-20", 260],
		]);
		purchases[0].quantity = 2;
		expect(rangeOf(purchases)).toBeNull();
	});

	it("gives no range when the price never moved", () => {
		expect(
			rangeOf(
				packs([
					["2026-07-04", 240],
					["2026-09-20", 240],
				]),
			),
		).toBeNull();
	});

	it("trusts a size in the name over the price", () => {
		expect(
			rangeOf(
				packs(
					[
						["2026-07-04", 240],
						["2026-09-20", 260],
					],
					{ productName: "PEITO FRANGO 500G" },
				),
			),
		).toBeNull();
	});

	it("doesn't take a count for a weight", () => {
		expect(
			rangeOf(
				packs(
					[
						["2026-07-04", 240],
						["2026-09-20", 460],
					],
					{ productName: "COXAS DE FRANGO 4 UN" },
				),
			),
		).toMatchObject({ sizesDiffer: false });
	});

	it("trusts one typed size on every pack the same way", () => {
		const purchases = packs(
			[
				["2026-07-04", 240],
				["2026-09-20", 260],
			],
			{ packSize: "500 g" },
		);
		// The same amount, written another way.
		purchases[1].packSize = "0.5 kg";
		expect(rangeOf(purchases)).toBeNull();
	});

	it("gives a range to packs typed at different sizes, whatever the product", () => {
		const purchases = packs(
			[
				["2026-07-04", 240],
				["2026-08-04", 240],
				["2026-09-20", 460],
			],
			{ productName: "MASSA ESPIRAIS", subcategoryId: "PANTRY:grains" },
		);
		purchases[0].packSize = "500 g";
		expect(rangeOf(purchases)).toBeNull();
		purchases[2].packSize = "1 kg";
		expect(rangeOf(purchases)).toMatchObject({
			minCents: 240,
			maxCents: 460,
			sizesDiffer: true,
		});
	});

	it("takes a typed size over the one in the name", () => {
		const purchases = packs(
			[
				["2026-07-04", 240],
				["2026-09-20", 260],
			],
			{ productName: "PEITO FRANGO 500G" },
		);
		purchases[1].packSize = "600 g";
		expect(rangeOf(purchases)).toMatchObject({ sizesDiffer: true });
	});

	it("doesn't trust the name on a pack whose size was cleared", () => {
		const purchases = packs(
			[
				["2026-07-04", 240],
				["2026-09-20", 260],
			],
			{ productName: "PEITO FRANGO 500G" },
		);
		purchases[1].packSize = "";
		expect(rangeOf(purchases)).toMatchObject({ sizesDiffer: false });
	});

	it("leaves food sold by weight alone: its price per kg is real", () => {
		expect(
			rangeOf(
				packs(
					[
						["2026-07-04", 240],
						["2026-09-20", 260],
					],
					{ unit: "kg" },
				),
			),
		).toBeNull();
	});

	it("reads two prices on one receipt as varying, whatever the product", () => {
		const twoPrices = packs(
			[
				["2026-07-04", 193],
				["2026-07-04", 209],
				["2026-09-20", 209],
			],
			{ subcategoryId: "PANTRY:spices-herbs" },
		);
		expect(rangeOf(twoPrices)).toMatchObject({ minCents: 193, maxCents: 209 });
	});

	it("still reads a shelf price that moved between receipts as a change", () => {
		const [history] = buildPriceHistory(
			packs(
				[
					["2026-07-04", 200],
					["2026-09-20", 220],
				],
				{ subcategoryId: "PANTRY:spices-herbs" },
			),
		);
		expect(history.stores[0]).toMatchObject({
			packRange: null,
			changePercent: 10,
		});
	});

	it("doesn't mistake a rounded multi-pack line for a second price", () => {
		// 3 for €1.00 divides to 33 cents; the same pack alone rang up at 34.
		const purchases = packs(
			[
				["2026-07-04", 100],
				["2026-07-04", 34],
				["2026-09-20", 34],
			],
			{ subcategoryId: "BAKERY:bread-rolls" },
		);
		purchases[0].quantity = 3;
		expect(rangeOf(purchases)).toBeNull();
	});

	it("leaves offers out of the range", () => {
		const purchases = packs([
			["2026-07-04", 318],
			["2026-08-04", 350],
			["2026-09-20", 294],
		]);
		purchases[1].discountCents = 200;
		expect(rangeOf(purchases)).toMatchObject({
			minCents: 294,
			maxCents: 318,
			packCount: 2,
		});
	});

	it("judges each store on its own purchases", () => {
		const [history] = buildPriceHistory([
			...packs([
				["2026-07-04", 318],
				["2026-09-20", 361],
			]),
			...packs([["2026-08-01", 299]], { storeName: "MERCADONA" }),
		]);
		expect(
			history.stores.map((s) => [s.storeName, s.packRange !== null]),
		).toEqual([
			["LIDL", true],
			["MERCADONA", false],
		]);
	});
});

describe("withoutUnweighedPacks", () => {
	/** `[date, cents, kg]` lines of one product, as Froiz prints a pack: 1,000 kg. */
	const lines = (
		bought: [on: string, cents: number, kg?: number][],
		overrides: Partial<PriceHistoryPurchase> = {},
	) =>
		bought.map(([on, cents, quantity = 1]) =>
			purchase({
				transactionDate: d(on),
				productId: "turkey",
				productName: "Bife peru com pimentão emb. kg",
				storeName: "FROIZ",
				quantity,
				printedUnitPriceCents: Math.round(cents / quantity),
				grossPriceCents: cents,
				...overrides,
			}),
		);
	/** What each kept line cost. */
	const kept = (purchases: PriceHistoryPurchase[]) =>
		withoutUnweighedPacks(purchases).map((p) => p.grossPriceCents);

	it("leaves out packs sold as 1 kg at ever-changing prices", () => {
		const packs = lines([
			["2026-09-10", 542],
			["2026-12-05", 639],
			["2026-12-23", 621],
		]);
		expect(kept(packs)).toEqual([]);
	});

	it("leaves them out when two happen to cost the same", () => {
		const packs = lines([
			["2026-09-10", 542],
			["2026-10-05", 639],
			["2026-11-23", 621],
			["2026-12-23", 621],
		]);
		expect(kept(packs)).toEqual([]);
	});

	it("goes by two prices on one receipt, even with a repeat", () => {
		const packs = lines([
			["2026-09-10", 542],
			["2026-09-10", 621],
			["2026-12-23", 621],
		]);
		expect(kept(packs)).toEqual([]);
	});

	it("keeps a single 1 kg line, among weighed ones or alone", () => {
		const carrots = lines([
			["2026-09-10", 54, 0.455],
			["2026-10-10", 129],
			["2026-12-10", 90, 0.7],
		]);
		expect(kept(carrots)).toEqual([54, 129, 90]);
		expect(kept(lines([["2026-12-23", 621]]))).toEqual([621]);
	});

	it("keeps a pack that really holds a kilo, and its price rise", () => {
		const twiceThenDearer = lines([
			["2026-09-10", 119],
			["2026-10-10", 119],
			["2026-12-10", 129],
		]);
		const [history] = buildPriceHistory(withoutUnweighedPacks(twiceThenDearer));
		expect(history).toMatchObject({
			unit: "kg",
			purchaseCount: 3,
			stores: [{ packRange: null, changePercent: 8 }],
		});
	});

	it("keeps a pack whose weight was typed", () => {
		const packs = lines([
			["2026-09-10", 542],
			["2026-12-05", 639],
			["2026-12-23", 621, 0.78],
		]);
		expect(kept(packs)).toEqual([621]);
	});

	it("doesn't take an offer for a second price", () => {
		const kilos = lines([
			["2026-09-10", 119],
			["2026-10-10", 129],
		]);
		kilos[1].discountCents = 30;
		expect(kept(kilos)).toEqual([119, 129]);
	});

	it("looks past a loyalty card, which changes no shelf price", () => {
		const kilos = lines([
			["2026-09-10", 119],
			["2026-10-10", 119],
		]);
		kilos[1].discountCents = 30;
		kilos[1].loyaltyDiscountCents = 30;
		expect(kept(kilos)).toEqual([119, 119]);
	});

	it("judges each product at each store by itself", () => {
		const one = lines([["2026-09-10", 542]]);
		const elsewhere = lines([["2026-10-10", 621]], { storeName: "LIDL" });
		const another = lines([["2026-11-10", 300]], { productId: "pear" });
		expect(kept([...one, ...elsewhere, ...another])).toEqual([542, 621, 300]);
	});

	it("leaves litres and pieces alone", () => {
		const prices: [string, number][] = [
			["2026-09-10", 542],
			["2026-12-05", 639],
		];
		expect(kept(lines(prices, { unit: "l" }))).toEqual([542, 639]);
		expect(kept(lines(prices, { unit: "pieces" }))).toEqual([542, 639]);
	});
});

describe("packSize", () => {
	const bought = (
		productName: string,
		quantities: number[],
		overrides: Partial<PriceHistoryPurchase> = {},
	) =>
		buildPriceHistory(
			quantities.map((quantity, i) =>
				purchase({
					transactionDate: d(`2026-0${i + 6}-01`),
					productName,
					quantity,
					unit: "pieces",
					...overrides,
				}),
			),
		)[0].packSize;

	it("carries the size in the name", () => {
		expect(bought("CHA CAMOMILA 25GRS", [1, 2])).toMatchObject({
			label: "25 g",
		});
	});

	it("is empty for food already sold by weight", () => {
		expect(bought("COUVE A PESO 1KG", [0.4, 1], { unit: "kg" })).toBeNull();
	});

	it("is empty for anything but food: the size may be what a bag holds", () => {
		expect(
			bought("SACOS LIXO 30L", [1, 1], { subcategoryId: "OTHER:not-food" }),
		).toBeNull();
	});

	it("is empty when a receipt may be counting a multipack's bottles", () => {
		expect(bought("AGUA 6X1.5L", [1, 2])).toMatchObject({ count: 6 });
		expect(bought("AGUA 6X1.5L", [1, 6])).toBeNull();
	});

	it("is what was typed, over the name", () => {
		expect(bought("QUEIJO COTTAGE", [1, 1])).toBeNull();
		expect(
			bought("QUEIJO COTTAGE", [1, 1], { packSize: "180 g" }),
		).toMatchObject({ label: "180 g" });
		expect(
			bought("CENOURA EMB. 500 G", [1, 1], { packSize: "1 kg" }),
		).toMatchObject({ label: "1 kg" });
		expect(bought("CENOURA EMB. 500 G", [1, 1], { packSize: "" })).toBeNull();
	});

	/** One pack a month at one price, each with its own typed size. */
	const typed = (sizes: (string | null)[], prices: number[] = []) =>
		buildPriceHistory(
			sizes.map((packSize, i) =>
				purchase({
					transactionDate: d(`2026-0${i + 5}-01`),
					productName: "QUEIJO COTTAGE",
					subcategoryId: "DAIRY:yogurt",
					unit: "pieces",
					grossPriceCents: prices[i] ?? 150,
					packSize,
				}),
			),
		)[0].packSize;

	it("is the size of the packs behind the latest price only", () => {
		expect(typed([null, "180 g"])).toMatchObject({ label: "180 g" });
		expect(typed(["180 g", null])).toBeNull();
		expect(typed(["500 g", "180 g"])).toMatchObject({ label: "180 g" });
	});

	it("is empty beside a range of prices", () => {
		expect(typed(["500 g", "180 g"], [300, 150])).toBeNull();
	});

	it("is empty when the latest month's packs hold different amounts", () => {
		const at = (iso: string, packSize: string | null) =>
			purchase({
				transactionDate: d(iso),
				productName: "QUEIJO COTTAGE",
				unit: "pieces",
				packSize,
			});
		const latest = (...sizes: (string | null)[]) =>
			buildPriceHistory([
				at("2026-06-01", "180 g"),
				...sizes.map((size, i) => at(`2026-07-0${i + 1}`, size)),
			])[0].packSize;
		expect(latest("180 g", "0.18 kg")).toMatchObject({ label: "180 g" });
		expect(latest("180 g", "200 g")).toBeNull();
		expect(latest("180 g", null)).toBeNull();
	});
});
