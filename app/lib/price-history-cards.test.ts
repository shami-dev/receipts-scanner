import { describe, expect, it } from "vitest";
import type {
	PriceHistoryPoint,
	ProductPriceHistory,
	StorePriceHistory,
} from "~/lib/price-history";
import {
	buildPricePanel,
	buildPricesPage,
	priceMonths,
	pricePanelCardCount,
	priceTicks,
	spreadLabels,
} from "~/lib/price-history-cards";

function point(
	monthKey: string,
	unitPriceCents: number,
	overrides: Partial<PriceHistoryPoint> = {},
): PriceHistoryPoint {
	return {
		monthKey,
		unitPriceCents,
		purchaseCount: 1,
		minUnitPriceCents: unitPriceCents,
		maxUnitPriceCents: unitPriceCents,
		cardUnitPriceCents: null,
		offerOnly: false,
		...overrides,
	};
}

function store(
	storeName: string,
	points: PriceHistoryPoint[],
	changePercent: number | null = null,
): StorePriceHistory {
	return { storeName, points, changePercent, packRange: null };
}

function history(
	stores: StorePriceHistory[],
	overrides: Partial<ProductPriceHistory> = {},
): ProductPriceHistory {
	return {
		productId: "banana",
		productName: "BANANA",
		productTypeName: "Banana",
		packSize: null,
		unit: "kg",
		stores,
		purchaseCount: 14,
		spentCents: 2140,
		...overrides,
	};
}

describe("priceTicks", () => {
	it("spans every price with three evenly spaced ticks", () => {
		const [lo, mid, hi] = priceTicks(99, 125);
		expect(lo).toBeLessThanOrEqual(99);
		expect(hi).toBeGreaterThanOrEqual(125);
		expect(mid - lo).toBe(hi - mid);
		expect([lo, mid, hi]).toEqual([75, 100, 125]);
	});

	it("gives a flat line room either side", () => {
		const [lo, , hi] = priceTicks(195, 195);
		expect(lo).toBeLessThan(195);
		expect(hi).toBeGreaterThan(195);
	});

	it("never steps in fractions of a cent", () => {
		for (const tick of priceTicks(10, 12)) {
			expect(Number.isInteger(tick)).toBe(true);
		}
	});
});

describe("priceMonths", () => {
	it("runs from the earliest month of any store to the latest, gaps kept", () => {
		const months = priceMonths(
			[
				store("LIDL", [point("2026-05", 100), point("2026-06", 100)]),
				store("ALDI", [point("2026-04", 100), point("2026-09", 100)]),
			],
			2026,
		);
		expect(months.map((m) => m.key)).toEqual([
			"2026-04",
			"2026-05",
			"2026-06",
			"2026-07",
			"2026-08",
			"2026-09",
		]);
		expect(months[0]).toMatchObject({ label: "Apr", longLabel: "April 2026" });
		expect(months.every((m) => m.showLabel)).toBe(true);
	});

	it("names the year where the axis crosses one", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-11", 100), point("2026-02", 100)])],
			2026,
		);
		expect(months.map((m) => m.label)).toEqual([
			"Nov 25",
			"Dec",
			"Jan 26",
			"Feb",
		]);
	});

	it("names the year of an axis wholly before the page's latest year", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-04", 100), point("2025-06", 100)])],
			2026,
		);
		expect(months.map((m) => m.label)).toEqual(["Apr 25", "May", "Jun"]);
	});

	it("names the year on the first label shown, when thinning skips the first month", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-03", 100), point("2025-12", 100)])],
			2026,
		);
		const shown = months.filter((m) => m.showLabel).map((m) => m.label);
		expect(months[0].showLabel).toBe(false);
		expect(shown[0]).toBe("Apr 25");
		expect(shown.slice(1).every((label) => !label.includes(" "))).toBe(true);
	});

	it("names each new year on its first label shown", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-06", 100), point("2026-05", 100)])],
			2026,
		);
		const shown = months.filter((m) => m.showLabel).map((m) => m.label);
		expect(shown).toEqual(["Jul 25", "Sept", "Nov", "Jan 26", "Mar", "May"]);
	});

	it("thins labels on a long axis, always keeping the latest month", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-01", 100), point("2026-01", 100)])],
			2026,
		);
		expect(months).toHaveLength(13);
		expect(months.filter((m) => m.showLabel).length).toBeLessThanOrEqual(7);
		expect(months[months.length - 1].showLabel).toBe(true);
	});
});

describe("spreadLabels", () => {
	it("leaves labels that are already apart where they are", () => {
		expect(spreadLabels([0.9, 0.2], 0.1)).toEqual([0.9, 0.2]);
	});

	it("pushes a label clear of the one above it", () => {
		const [a, b] = spreadLabels([0.5, 0.48], 0.1);
		expect(a).toBe(0.5);
		expect(b).toBeCloseTo(0.4);
	});

	it("keeps a stack pushed past the bottom inside the plot", () => {
		const placed = spreadLabels([0.05, 0.04, 0.03], 0.1);
		expect(Math.min(...placed)).toBeGreaterThanOrEqual(0);
	});
});

describe("buildPricesPage", () => {
	const page = (histories: ProductPriceHistory[], omitted = 0) =>
		buildPricesPage(histories, omitted);

	it("says how much the headline store's price moved, and since when", () => {
		const { cards } = page([
			history([
				store(
					"MERCADONA",
					[point("2026-05", 120), point("2026-06", 120), point("2026-08", 125)],
					4,
				),
			]),
		]);
		expect(cards[0]).toMatchObject({
			priceText: "€1.25",
			unitLabel: "per kg",
			sentence: "Up 4% at MERCADONA since May, from €1.20.",
			change: { direction: "up", text: "4%" },
			footer: "14 purchases · €21.40 spent",
		});
	});

	it("reports a fall with its own word", () => {
		const { cards } = page([
			history([
				store("MERCADONA", [point("2026-04", 265), point("2026-08", 150)], -43),
			]),
		]);
		expect(cards[0].sentence).toBe(
			"Down 43% at MERCADONA since April, from €2.65.",
		);
		expect(cards[0].change).toEqual({ direction: "down", text: "43%" });
	});

	it("has no change figure with only one regular month", () => {
		const { cards } = page([
			history(
				[
					store("LIDL", [
						point("2026-06", 169, { offerOnly: true }),
						point("2026-08", 199),
					]),
				],
				{ unit: "kg" },
			),
		]);
		expect(cards[0]).toMatchObject({
			priceText: "€1.99",
			sentence:
				"Latest price at LIDL, in August. Only one month at the regular price so far, so no change yet.",
			change: null,
			hasOfferOnly: true,
		});
	});

	it("says a price seen only on offer is an offer price", () => {
		const { cards } = page([
			history([
				store("LIDL", [
					point("2026-06", 169, { offerOnly: true }),
					point("2026-07", 159, { offerOnly: true }),
				]),
			]),
		]);
		expect(cards[0].priceText).toBe("€1.59");
		expect(cards[0].sentence).toMatch(/^Offer price at LIDL, in July\./);
	});

	it("names the year of a starting month outside the axis's final year", () => {
		const { cards } = page([
			history([
				store("LIDL", [point("2025-11", 100), point("2026-02", 110)], 10),
			]),
		]);
		expect(cards[0].sentence).toBe(
			"Up 10% at LIDL since November 2025, from €1.00.",
		);
	});

	it("draws the headline solid between neighbouring months and dotted across a gap", () => {
		const { cards } = page([
			history([
				store("MERCADONA", [
					point("2026-04", 400),
					point("2026-05", 400),
					point("2026-06", 380, { offerOnly: true }),
					point("2026-08", 450),
				]),
			]),
		]);
		const [series] = cards[0].series;
		expect(
			series.segments.map((s) => [
				s.from.monthIndex,
				s.to.monthIndex,
				s.dotted,
			]),
		).toEqual([
			[0, 1, false],
			// June was offer-only: never joined, so May runs dotted to August.
			[1, 4, true],
		]);
	});

	it("draws other stores dotted, with their own shape", () => {
		const { cards } = page([
			history([
				store("MERCADONA", [point("2026-04", 400), point("2026-05", 400)]),
				store("LIDL", [point("2026-04", 350), point("2026-05", 360)]),
				store("CONTINENTE", [point("2026-04", 430), point("2026-05", 440)]),
			]),
		]);
		expect(
			cards[0].series.map((s) => [s.storeName, s.marker, s.headline]),
		).toEqual([
			["MERCADONA", "circle", true],
			["LIDL", "square", false],
			["CONTINENTE", "diamond", false],
		]);
		expect(cards[0].series[1].segments[0].dotted).toBe(true);
	});

	it("draws at most three stores and counts the rest", () => {
		const { cards } = page([
			history(
				["A", "B", "C", "D", "E"].map((name) =>
					store(name, [point("2026-04", 100), point("2026-05", 100)]),
				),
			),
		]);
		expect(cards[0].series).toHaveLength(3);
		expect(cards[0].hiddenStoreCount).toBe(2);
	});

	it("titles a one-store tooltip with the store, and lists its details", () => {
		const { cards } = page([
			history([
				store("MERCADONA", [
					point("2026-06", 120),
					point("2026-07", 122, {
						purchaseCount: 3,
						minUnitPriceCents: 119,
						maxUnitPriceCents: 125,
					}),
				]),
			]),
		]);
		expect(cards[0].tooltips[1]).toEqual({
			monthIndex: 1,
			title: "July 2026 · MERCADONA",
			rows: [
				{
					storeName: "MERCADONA",
					marker: "circle",
					headline: true,
					valueText: "€1.22 per kg",
					details: ["3 purchases · €1.19–€1.25"],
				},
			],
		});
	});

	it("tells the user what they paid with a loyalty card", () => {
		const { cards } = page([
			history(
				[
					store("LIDL", [
						point("2026-07", 95),
						point("2026-08", 95, { purchaseCount: 2, cardUnitPriceCents: 79 }),
					]),
				],
				{ unit: "pieces" },
			),
		]);
		expect(cards[0].tooltips[1].rows[0]).toMatchObject({
			valueText: "€0.95 per item",
			details: ["2 purchases", "You paid €0.79 with your card"],
		});
	});

	it("prices a product sold by the litre per l", () => {
		const { cards } = page([
			history([store("GALP", [point("2026-07", 169), point("2026-08", 172)])], {
				unit: "l",
			}),
		]);
		expect(cards[0].unitLabel).toBe("per l");
		expect(cards[0].tooltips[1].rows[0].valueText).toBe("€1.72 per l");
	});

	it("lists every store bought at that month in one tooltip", () => {
		const { cards } = page([
			history([
				store("MERCADONA", [point("2026-06", 120), point("2026-07", 122)]),
				store("LIDL", [
					point("2026-06", 119),
					point("2026-07", 99, { offerOnly: true }),
				]),
			]),
		]);
		const july = cards[0].tooltips[1];
		expect(july.title).toBe("July 2026");
		expect(july.rows.map((r) => r.storeName)).toEqual(["MERCADONA", "LIDL"]);
		expect(july.rows[1].details).toContain("Offer price only");
	});

	it("gives each card its own months, not the page's", () => {
		const { cards } = page([
			history([store("LIDL", [point("2026-01", 100), point("2026-03", 110)])], {
				productId: "early",
			}),
			history([store("LIDL", [point("2026-07", 100), point("2026-08", 110)])], {
				productId: "late",
			}),
		]);
		expect(cards.map((c) => c.months.map((m) => m.key))).toEqual([
			// February wasn't bought, but it sits inside the span, so it keeps its place.
			["2026-01", "2026-02", "2026-03"],
			["2026-07", "2026-08"],
		]);
		expect(cards[1].series[0].points.map((p) => p.monthIndex)).toEqual([0, 1]);
		expect(cards[1].tooltips.map((t) => t.monthIndex)).toEqual([0, 1]);
	});

	it("spans only the stores it draws", () => {
		const { cards } = page([
			history([
				...["A", "B", "C"].map((name) =>
					store(name, [point("2026-04", 100), point("2026-05", 100)]),
				),
				store("D", [point("2025-01", 100), point("2026-09", 100)]),
			]),
		]);
		expect(cards[0].months.map((m) => m.key)).toEqual(["2026-04", "2026-05"]);
	});

	it("explains purchases left out for want of a printed weight", () => {
		expect(page([], 0).omittedNote).toBeNull();
		expect(page([], 1).omittedNote).toBe(
			"1 purchase isn't shown because its receipt doesn't include the weight or volume.",
		);
		expect(page([], 3).omittedNote).toBe(
			"3 purchases aren't shown because their receipts don't include the weight or volume.",
		);
	});
});

describe("pricePanelCardCount", () => {
	it("shows three cards, or six once there are six", () => {
		expect([0, 1, 2, 3, 5, 6, 9].map(pricePanelCardCount)).toEqual([
			0, 1, 2, 3, 3, 6, 6,
		]);
	});
});

describe("buildPricePanel", () => {
	const product = (id: string, s: StorePriceHistory[]) =>
		history(s, { productId: id, productName: id.toUpperCase() });

	it("isn't drawn when no product qualifies", () => {
		expect(buildPricePanel([])).toBeNull();
	});

	it("keeps the ranked order and caps at an even row", () => {
		const ranked = ["a", "b", "c", "d", "e"].map((id) =>
			product(id, [
				store("LIDL", [point("2026-04", 100), point("2026-05", 110)], 10),
			]),
		);
		const panel = buildPricePanel(ranked);
		expect(panel?.cards.map((c) => c.productId)).toEqual(["a", "b", "c"]);
	});

	it("says the change and since when, and at which store", () => {
		const panel = buildPricePanel([
			product("banana", [
				store("MERCADONA", [point("2026-05", 120), point("2026-09", 125)], 4),
			]),
		]);
		expect(panel?.cards[0]).toMatchObject({
			priceText: "€1.25",
			unitLabel: "per kg",
			change: { direction: "up", text: "4%" },
			summary: "4% since May",
			storeText: "at MERCADONA",
		});
	});

	it("says latest or offer price while there's no change to show", () => {
		const panel = buildPricePanel([
			product("one", [store("LIDL", [point("2026-04", 100)])]),
			product("offer", [
				store("LIDL", [point("2026-04", 90, { offerOnly: true })]),
			]),
		]);
		expect(panel?.cards.map((c) => c.summary)).toEqual([
			"Latest price",
			"Offer price",
		]);
	});

	it("plots only the headline store, scaled to its own prices", () => {
		const panel = buildPricePanel([
			product("banana", [
				store("MERCADONA", [point("2026-04", 100), point("2026-06", 200)], 100),
				store("LIDL", [point("2026-05", 1000)]),
			]),
		]);
		const card = panel?.cards[0];
		expect(card?.points.map((p) => [p.monthIndex, p.yFraction])).toEqual([
			[0, 0.1],
			[2, 0.9],
		]);
		expect(card?.segments).toHaveLength(1);
		expect(card?.segments[0].dotted).toBe(true);
	});

	it("draws a small move as a small move, not a full swing", () => {
		const panel = buildPricePanel([
			product("banana", [
				store("MERCADONA", [point("2026-04", 100), point("2026-05", 101)], 1),
			]),
		]);
		const [from, to] = panel?.cards[0].points ?? [];
		expect(to.yFraction - from.yFraction).toBeGreaterThan(0);
		expect(to.yFraction - from.yFraction).toBeLessThan(0.05);
	});

	it("puts a flat line mid-plot", () => {
		const panel = buildPricePanel([
			product("banana", [
				store("LIDL", [point("2026-04", 100), point("2026-09", 100)], 0),
			]),
		]);
		for (const p of panel?.cards[0].points ?? []) {
			expect(p.yFraction).toBeCloseTo(0.5);
		}
	});

	it("labels each end with its month and the price plotted there", () => {
		const panel = buildPricePanel([
			product("banana", [
				store(
					"MERCADONA",
					[
						point("2026-04", 120),
						point("2026-06", 125),
						point("2026-09", 99, { offerOnly: true }),
					],
					4,
				),
			]),
		]);
		expect(panel?.cards[0]).toMatchObject({
			monthCount: 6,
			ends: [
				{ monthLabel: "Apr", priceText: "€1.20" },
				{ monthLabel: "Sept", priceText: "€0.99" },
			],
		});
	});

	it("runs each sparkline over its own headline store's months", () => {
		const panel = buildPricePanel([
			product("a", [
				store("LIDL", [point("2026-01", 100), point("2026-02", 110)], 10),
			]),
			product("b", [
				store("LIDL", [point("2026-05", 100), point("2026-09", 110)], 10),
				// Not plotted, so it doesn't stretch the line's axis.
				store("ALDI", [point("2026-01", 90)]),
			]),
		]);
		expect(
			panel?.cards.map((c) => [c.monthCount, c.ends.map((e) => e.monthLabel)]),
		).toEqual([
			[2, ["Jan", "Feb"]],
			[5, ["May", "Sept"]],
		]);
	});

	it("labels a single month once", () => {
		const panel = buildPricePanel([
			product("one", [store("LIDL", [point("2026-04", 100)])]),
		]);
		expect(panel?.cards[0]).toMatchObject({
			monthCount: 1,
			ends: [{ monthLabel: "Apr", priceText: "€1.00" }],
		});
	});
});
