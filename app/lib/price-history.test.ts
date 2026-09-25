import { describe, expect, it } from "vitest";
import {
	buildPriceHistory,
	type PriceHistoryPurchase,
} from "~/lib/price-history";

function purchase(
	overrides: Partial<PriceHistoryPurchase> & { transactionDate: Date },
): PriceHistoryPurchase {
	return {
		productTypeId: "banana",
		productTypeName: "Bananas",
		storeName: "LIDL",
		unit: "kg",
		quantity: 1,
		grossPriceCents: 100,
		discountCents: 0,
		loyaltyDiscountCents: 0,
		...overrides,
	};
}

const d = (iso: string) => new Date(iso);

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
			productTypeId: "banana",
			productTypeName: "Bananas",
		});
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
});
