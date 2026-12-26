import { describe, expect, it } from "vitest";
import type {
	PriceHistoryPoint,
	ProductPriceHistory,
	StorePriceHistory,
} from "~/lib/price-history";
import {
	buildPricePanel,
	buildPricesPage,
	type PriceCard,
	type PricesPage,
	priceMonths,
	pricePanelCardCount,
	priceTicks,
	spreadLabels,
} from "~/lib/price-history-cards";
import { readPackSize } from "~/lib/product-name";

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

/** A store whose packs vary in weight: a price per pack, and the monthly points they fold into. */
function packStore(
	storeName: string,
	packs: [monthKey: string, unitPriceCents: number][],
	offers: PriceHistoryPoint[] = [],
): StorePriceHistory {
	const months = [...new Set(packs.map(([monthKey]) => monthKey))];
	const cents = packs.map(([, price]) => price);
	const points = months.map((monthKey) => {
		const inMonth = packs.filter(([m]) => m === monthKey).map(([, p]) => p);
		const mean = inMonth.reduce((sum, p) => sum + p, 0) / inMonth.length;
		return point(monthKey, Math.round(mean), {
			purchaseCount: inMonth.length,
			minUnitPriceCents: Math.min(...inMonth),
			maxUnitPriceCents: Math.max(...inMonth),
		});
	});
	return {
		storeName,
		points: [...points, ...offers].sort((a, b) =>
			a.monthKey.localeCompare(b.monthKey),
		),
		// Still worked out for varying packs, so the page has to leave it out.
		changePercent: -14,
		packRange: {
			minCents: Math.min(...cents),
			maxCents: Math.max(...cents),
			sizesDiffer: false,
			packCount: packs.length,
			prices: packs.map(([monthKey, unitPriceCents]) => ({
				monthKey,
				unitPriceCents,
			})),
		},
	};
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

/** Every card on the page, in the order its groups are shown. */
const allCards = (page: PricesPage): PriceCard[] => [
	...page.changed,
	...(page.pack?.cards ?? []),
	...(page.noComparison?.cards ?? []),
	...(page.same?.cards ?? []),
];

describe("priceTicks", () => {
	// Used to look for a step forever, which hung the page.
	it.each([
		[0, Number.POSITIVE_INFINITY],
		[Number.NaN, Number.NaN],
	])("throws rather than search without end from %d to %d", (min, max) => {
		expect(() => priceTicks(min, max)).toThrow(/No price axis/);
	});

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

describe("priceTicks from €1,000", () => {
	it("steps in whole euros, so no two labels round to the same one", () => {
		for (const [min, max] of [
			[120000, 120049],
			[99800, 100010],
			[1234567, 1299999],
			[100000, 100000],
		]) {
			const ticks = priceTicks(min, max);
			expect(ticks[0]).toBeLessThanOrEqual(min);
			expect(ticks[2]).toBeGreaterThanOrEqual(max);
			expect(ticks.every((t) => t % 100 === 0)).toBe(true);
			expect(new Set(ticks).size).toBe(3);
		}
	});

	it("keeps its cents below that", () => {
		expect(priceTicks(99, 125)).toEqual([75, 100, 125]);
		expect(priceTicks(99900, 99910).some((t) => t % 100 !== 0)).toBe(true);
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
		expect(shown.length).toBeLessThanOrEqual(5);
		expect(shown.slice(1).every((label) => !label.includes(" "))).toBe(true);
	});

	it("names each new year on its first label shown", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-06", 100), point("2026-05", 100)])],
			2026,
		);
		const shown = months.filter((m) => m.showLabel).map((m) => m.label);
		expect(shown).toEqual(["Aug 25", "Nov", "Feb 26", "May"]);
	});

	it("thins labels on a long axis, always keeping the latest month", () => {
		const months = priceMonths(
			[store("LIDL", [point("2025-01", 100), point("2026-01", 100)])],
			2026,
		);
		expect(months).toHaveLength(13);
		expect(months.filter((m) => m.showLabel).length).toBeLessThanOrEqual(4);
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
	const page = (histories: ProductPriceHistory[], omitted = 0) => {
		const built = buildPricesPage(histories, omitted);
		return { ...built, cards: allCards(built) };
	};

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

	it("says a price that started free has no percentage, not that it's one month old", () => {
		const freeFirst = history([
			store("LIDL", [point("2026-07", 0), point("2026-08", 150)]),
		]);
		const built = buildPricesPage([freeFirst], 0);
		expect(built.noComparison?.note).toBe("Not enough prices to compare yet.");
		expect(built.noComparison?.cards[0]).toMatchObject({
			priceText: "€1.50",
			sentence:
				"Latest price at LIDL, in August. It was free in July, so there's no percentage to show.",
			change: null,
		});
	});

	it("counts a product that was always free as the same price", () => {
		const built = buildPricesPage(
			[history([store("LIDL", [point("2026-07", 0), point("2026-08", 0)])])],
			0,
		);
		expect(built.noComparison).toBeNull();
		expect(built.same?.cards[0]).toMatchObject({
			sentence: "Same price at LIDL since July.",
			change: { direction: "same", text: "0%" },
		});
	});

	it("drops the cents from an axis that reaches €1,000, but not from the price", () => {
		const { cards } = page([
			history([
				store("LIDL", [point("2026-07", 123456), point("2026-08", 154999)], 26),
			]),
		]);
		expect(cards[0].priceText).toBe("€1,549.99");
		for (const { label } of cards[0].ticks) {
			expect(label).toMatch(/^€\d,\d{3}$/);
		}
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
					eachPriceText: null,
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

describe("buildPricesPage groups", () => {
	const changedStore = () =>
		store("LIDL", [point("2026-04", 100), point("2026-05", 110)], 10);
	const sameStore = () =>
		store("LIDL", [point("2026-04", 100), point("2026-05", 100)], 0);
	const oneMonthStore = () => store("LIDL", [point("2026-04", 100)]);
	const varyingStore = () =>
		packStore("LIDL", [
			["2026-04", 361],
			["2026-05", 294],
		]);
	const product = (id: string, s: StorePriceHistory[]) =>
		history(s, { productId: id });
	const ids = (cards: PriceCard[] | undefined) =>
		cards?.map((c) => c.productId);

	it("sorts products by their headline store, keeping the ranked order", () => {
		const page = buildPricesPage(
			[
				product("same-1", [sameStore()]),
				product("pack-1", [varyingStore()]),
				product("changed-1", [changedStore()]),
				product("one-1", [oneMonthStore()]),
				product("changed-2", [changedStore()]),
				product("same-2", [sameStore()]),
				product("pack-2", [varyingStore()]),
			],
			0,
		);
		expect(page.productCount).toBe(7);
		expect(ids(page.changed)).toEqual(["changed-1", "changed-2"]);
		expect(ids(page.pack?.cards)).toEqual(["pack-1", "pack-2"]);
		expect(ids(page.noComparison?.cards)).toEqual(["one-1"]);
		expect(ids(page.same?.cards)).toEqual(["same-1", "same-2"]);
	});

	it("leaves out a group with no products", () => {
		const page = buildPricesPage([product("changed", [changedStore()])], 0);
		expect(page).toMatchObject({ pack: null, noComparison: null, same: null });
	});

	it("lets only the headline store decide", () => {
		const page = buildPricesPage(
			[
				product("fixed", [changedStore(), varyingStore()]),
				product("varying", [varyingStore(), changedStore()]),
			],
			0,
		);
		expect(ids(page.changed)).toEqual(["fixed"]);
		expect(ids(page.pack?.cards)).toEqual(["varying"]);
	});

	it("counts a move too small for a whole percent as a change", () => {
		const nudged = (from: number, to: number) =>
			buildPricesPage(
				[
					product("wine", [
						store("LIDL", [point("2026-04", from), point("2026-05", to)], 0),
					]),
				],
				0,
			);
		const up = nudged(999, 1002);
		expect(up.same).toBeNull();
		expect(up.changed[0]).toMatchObject({
			sentence: "Up less than 1% at LIDL since April, from €9.99.",
			change: { direction: "up", text: "<1%" },
		});
		expect(nudged(1002, 999).changed[0].change?.direction).toBe("down");
	});

	it("says the regular price is the one that stayed, with a later offer", () => {
		const page = buildPricesPage(
			[
				product("same", [
					store(
						"LIDL",
						[
							point("2026-04", 100),
							point("2026-05", 100),
							point("2026-06", 70, { offerOnly: true }),
						],
						0,
					),
				]),
			],
			0,
		);
		expect(page.same?.note).toBe(
			"The latest regular price is the same as the first.",
		);
		expect(page.same?.cards[0].priceText).toBe("€1.00");
	});

	it("doesn't claim a regular month for a product only bought on offer", () => {
		const offerOnly = store("LIDL", [
			point("2026-04", 90, { offerOnly: true }),
			point("2026-05", 80, { offerOnly: true }),
		]);
		const one = buildPricesPage([product("one", [oneMonthStore()])], 0);
		const both = buildPricesPage(
			[product("one", [oneMonthStore()]), product("offer", [offerOnly])],
			0,
		);
		expect(one.noComparison?.note).toBe(
			"One month at the regular price so far.",
		);
		expect(both.noComparison?.note).toBe(
			"Fewer than two months at the regular price so far.",
		);
		expect(both.noComparison?.cards.map((c) => c.offers)).toEqual([
			null,
			"always",
		]);
	});
});

describe("packs of varying weight", () => {
	it("doesn't promise a dot per pack when packs share one", () => {
		const twoAtOnePrice = thighs();
		if (twoAtOnePrice.packRange) twoAtOnePrice.packRange.packCount = 6;
		const c = card([twoAtOnePrice]);
		expect(c.sentence).toMatch(/^6 packs at MERCADONA/);
		expect(c.series[0].dotsText).toBe("one dot per price");
	});

	it("names the year of a first pack bought in an earlier one", () => {
		const c = card([
			packStore("LIDL", [
				["2025-11", 235],
				["2026-02", 206],
			]),
		]);
		expect(c.sentence).toMatch(/^2 packs at LIDL since November 2025\./);
	});

	const card = (
		stores: StorePriceHistory[],
		overrides: Partial<ProductPriceHistory> = {},
	) =>
		allCards(
			buildPricesPage([history(stores, { unit: "pieces", ...overrides })], 0),
		)[0];
	const thighs = () =>
		packStore("MERCADONA", [
			["2026-07", 318],
			["2026-09", 294],
			["2026-09", 361],
			["2026-11", 307],
			["2026-12", 342],
		]);

	it("gives a range and a reason, and never a percentage", () => {
		const c = card([thighs()]);
		expect(c).toMatchObject({
			priceText: "€2.94–€3.61",
			unitLabel: "per pack",
			change: null,
			sentence:
				"5 packs at MERCADONA since July. The receipts don't include the weight, so a higher price may just be a bigger pack.",
		});
		expect(JSON.stringify(c)).not.toContain("%");
	});

	it("blames the sizes where they are known to differ", () => {
		const varying = thighs();
		if (varying.packRange) varying.packRange.sizesDiffer = true;
		expect(card([varying]).sentence).toBe(
			"5 packs at MERCADONA since July. They were different sizes, so a higher price may just be a bigger pack.",
		);
		const noteOf = (...stores: StorePriceHistory[]) =>
			buildPricesPage(
				stores.map((store, i) =>
					history([store], { productId: `p${i}`, unit: "pieces" }),
				),
				0,
			).pack?.note;
		expect(noteOf(thighs())).toContain("the receipts don't include it");
		expect(noteOf(thighs(), varying)).toBe(
			"These packs can differ in size, so there's no percentage.",
		);
	});

	it("says in, not since, when every pack was bought in one month", () => {
		const c = card([
			packStore("LIDL", [
				["2026-09", 235],
				["2026-09", 206],
			]),
		]);
		expect(c.sentence).toMatch(/^2 packs at LIDL in September\./);
	});

	it("draws one point per pack and joins none of them", () => {
		const [series] = card([thighs()]).series;
		expect(series.dotsText).toBe("one dot per pack");
		expect(series.points.map((p) => p.monthIndex)).toEqual([0, 2, 2, 4, 5]);
		expect(series.segments).toEqual([]);
	});

	it("scales to the packs, not to their monthly average", () => {
		const { series, ticks } = card([
			packStore("LIDL", [
				["2026-08", 300],
				["2026-09", 100],
				["2026-09", 500],
			]),
		]);
		expect(ticks.map((t) => t.label)).toEqual(["€0.00", "€2.50", "€5.00"]);
		expect(series[0].points.map((p) => p.yFraction)).toEqual([0.6, 0.2, 1]);
	});

	it("keeps a month bought only on offer as a hollow point", () => {
		const c = card([
			packStore(
				"LIDL",
				[
					["2026-07", 318],
					["2026-09", 294],
				],
				[point("2026-08", 199, { offerOnly: true })],
			),
		]);
		expect(c.series[0].points.map((p) => [p.monthIndex, p.offerOnly])).toEqual([
			[0, false],
			[1, true],
			[2, false],
		]);
		expect(c.hasOfferOnly).toBe(true);
		expect(c.priceText).toBe("€2.94–€3.18");
	});

	it("gives a month's packs as a range in its tooltip", () => {
		const { tooltips } = card([thighs()]);
		expect(tooltips.map((t) => t.rows[0].valueText)).toEqual([
			"€3.18 per pack",
			"€2.94–€3.61 per pack",
			"€3.07 per pack",
			"€3.42 per pack",
		]);
		expect(tooltips[1].rows[0]).toMatchObject({
			details: ["2 purchases"],
			eachPriceText: null,
		});
	});

	it("lists every pack for the table when a range leaves some out", () => {
		const { tooltips } = card([
			packStore("LIDL", [
				["2026-08", 300],
				["2026-09", 100],
				["2026-09", 250],
				["2026-09", 500],
			]),
		]);
		expect(tooltips[1].rows[0].eachPriceText).toBe("€1.00, €2.50, €5.00");
	});

	it("says a card price over several packs is an average", () => {
		const s = thighs();
		s.points[0].cardUnitPriceCents = 300;
		s.points[1].cardUnitPriceCents = 310;
		const { tooltips } = card([s]);
		expect(tooltips[0].rows[0].details[1]).toBe(
			"You paid €3.00 with your card",
		);
		expect(tooltips[1].rows[0].details[1]).toBe(
			"You paid €3.10 on average with your card",
		);
	});

	it("judges each store by itself", () => {
		const c = card([
			store("LIDL", [point("2026-07", 300), point("2026-08", 330)], 10),
			thighs(),
		]);
		expect(c.unitLabel).toBe("per item");
		expect(c.series.map((s) => [s.dotsText, s.segments.length])).toEqual([
			[null, 1],
			["one dot per pack", 0],
		]);
		expect(c.tooltips[0].rows.map((r) => r.valueText)).toEqual([
			"€3.00 per item",
			"€3.18 per pack",
		]);
	});
});

describe("card titles and prices by size", () => {
	const card = (overrides: Partial<ProductPriceHistory>, cents = 127) =>
		allCards(
			buildPricesPage(
				[
					history(
						[
							store(
								"LIDL",
								[point("2026-04", 99), point("2026-05", cents)],
								28,
							),
						],
						{ unit: "pieces", ...overrides },
					),
				],
				0,
			),
		)[0];

	it("titles a card by product type, with the printed name under it", () => {
		expect(
			card({ productTypeName: "Olive oil", productName: "AZEITE 75CL" }),
		).toMatchObject({
			title: "Olive oil",
			printedName: "AZEITE 75CL",
			fullName: "Olive oil, AZEITE 75CL",
		});
	});

	it("drops the printed name when it's the same as the title", () => {
		expect(
			card({ productTypeName: "KEFIR", productName: "KEFIR" }),
		).toMatchObject({ title: "KEFIR", printedName: null, fullName: "KEFIR" });
	});

	it.each([
		["OVO 320ML", 127, ["€3.97", "per l", "320 ml pack"]],
		["AGUA 6X1.5L", 234, ["€0.26", "per l", "6 × 1.5 l pack"]],
		["PEPINOS 670/370G", 189, ["€5.11", "per kg drained", "370 g of 670 g"]],
		["12 OVOS CLASSE L", 300, ["€0.25", "per piece", "pack of 12"]],
	])("works out %s by its size, leaving the price charged", (name, cents, [
		priceText,
		unitText,
		packText,
	]) => {
		const c = card({ productName: name, packSize: readPackSize(name) }, cents);
		expect(c.priceBySize).toEqual({ priceText, unitText, packText });
		expect(c.unitLabel).toBe("per item");
		expect(c.priceText).toBe(`€${(cents / 100).toFixed(2)}`);
	});

	it("works from the regular price, or an offer when that's all there is", () => {
		const sized = (points: PriceHistoryPoint[]) =>
			allCards(
				buildPricesPage(
					[
						history([store("LIDL", points)], {
							unit: "pieces",
							packSize: readPackSize("CHA 100G"),
						}),
					],
					0,
				),
			)[0].priceBySize?.priceText;
		const offer = point("2026-06", 70, { offerOnly: true });
		expect(sized([point("2026-04", 100), offer])).toBe("€10.00");
		expect(sized([offer])).toBe("€7.00");
	});

	it("has no price by size without one in the name", () => {
		expect(card({ packSize: null }).priceBySize).toBeNull();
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

	it("keeps the ranked order inside a group and caps at an even row", () => {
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

	it("fills up in the page's group order, whatever was spent most on", () => {
		const months = (from: number, to: number) => [
			point("2026-04", from),
			point("2026-05", to),
		];
		const ranked = [
			product("same", [store("LIDL", months(100, 100), 0)]),
			product("once", [store("LIDL", [point("2026-04", 100)])]),
			product("pack", [
				packStore("LIDL", [
					["2026-04", 361],
					["2026-05", 310],
				]),
			]),
			product("up", [store("LIDL", months(100, 110), 10)]),
			product("down", [store("LIDL", months(100, 90), -10)]),
			product("tiny", [store("LIDL", months(999, 1002), 0)]),
		];
		const ids = buildPricePanel(ranked)?.cards.map((c) => c.productId);
		expect(ids).toEqual(["up", "down", "tiny", "pack", "once", "same"]);
		expect(ids).toEqual(
			allCards(buildPricesPage(ranked, 0)).map((c) => c.productId),
		);
		// Grouped before it's cut, so a change low in the ranking still gets in.
		expect(
			buildPricePanel(ranked.slice(0, 5))?.cards.map((c) => c.productId),
		).toEqual(["up", "down", "pack"]);
	});

	it("titles a card as the page does", () => {
		const stores = [store("LIDL", [point("2026-04", 100)])];
		const panel = buildPricePanel([
			history(stores, { productName: "PEPINO", productTypeName: "Cucumber" }),
			history(stores, { productName: "Kefir", productTypeName: "Kefir" }),
		]);
		expect(panel?.cards.map((c) => [c.title, c.printedName])).toEqual([
			["Cucumber", "PEPINO"],
			["Kefir", null],
		]);
	});

	it("gives packs of varying weight a range, and never a percentage", () => {
		const panel = buildPricePanel([
			product("chicken", [
				packStore(
					"LIDL",
					[
						["2026-04", 361],
						["2026-06", 294],
						["2026-06", 310],
					],
					[point("2026-05", 250, { offerOnly: true })],
				),
			]),
		]);
		const card = panel?.cards[0];
		expect(card).toMatchObject({
			unitLabel: "per pack",
			priceText: "€2.94–€3.61",
			isRange: true,
			change: null,
			summary: "Depends on the pack",
			segments: [],
			ends: [
				{ monthLabel: "Apr", priceText: null },
				{ monthLabel: "Jun", priceText: null },
			],
		});
		expect(card?.points.map((p) => [p.monthIndex, p.offerOnly])).toEqual([
			[0, false],
			[1, true],
			[2, false],
			[2, false],
		]);
		expect(JSON.stringify(card)).not.toContain("%");
	});

	it("says less than 1% where a move rounds to nothing", () => {
		const panel = buildPricePanel([
			product("wine", [
				store("LIDL", [point("2026-04", 1002), point("2026-05", 999)], 0),
			]),
		]);
		expect(panel?.cards[0]).toMatchObject({
			change: { direction: "down", text: "<1%" },
			summary: "<1% since April",
		});
	});

	it("adds the price per kg or per litre when the name gives a size", () => {
		const stores = [store("LIDL", [point("2026-04", 749)])];
		const panel = buildPricePanel([
			history(stores, {
				unit: "pieces",
				packSize: readPackSize("AZEITE 75CL"),
			}),
			history(stores, { unit: "pieces" }),
		]);
		expect(panel?.cards.map((c) => c.priceBySizeText)).toEqual([
			"€9.99 per l",
			null,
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

	it("puts a line that was always free mid-plot too", () => {
		const panel = buildPricePanel([
			product("free", [
				store("LIDL", [point("2026-04", 0), point("2026-09", 0)]),
			]),
		]);
		expect(panel?.cards[0].points.map((p) => p.yFraction)).toEqual([0.5, 0.5]);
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

	/** The end labels of a line between two months, on a page whose latest year is 2026. */
	const endLabels = (first: string, last: string) => {
		const panel = buildPricePanel([
			product("banana", [
				store("LIDL", [point(first, 100), point(last, 110)], 10),
			]),
			product("latest", [store("LIDL", [point("2026-06", 100)])]),
		]);
		const ends = panel?.cards[0].ends ?? [];
		expect(ends.map((e) => e.monthKey)).toEqual([first, last]);
		return ends.map((e) => e.monthLabel);
	};

	it("names the year at both ends of a line that crosses one", () => {
		expect(endLabels("2025-02", "2026-01")).toEqual(["Feb 25", "Jan 26"]);
		expect(endLabels("2025-04", "2026-05")).toEqual(["Apr 25", "May 26"]);
		expect(endLabels("2025-12", "2026-01")).toEqual(["Dec 25", "Jan 26"]);
	});

	it("names both years on a line of several years, even between the same months", () => {
		expect(endLabels("2023-04", "2026-05")).toEqual(["Apr 23", "May 26"]);
		expect(endLabels("2024-05", "2026-05")).toEqual(["May 24", "May 26"]);
	});

	it("names no year on a line inside the page's latest year, however long", () => {
		expect(endLabels("2026-01", "2026-12")).toEqual(["Jan", "Dec"]);
	});

	it("names the year on a line wholly before the page's latest year", () => {
		expect(endLabels("2025-02", "2025-11")).toEqual(["Feb 25", "Nov 25"]);
		const panel = buildPricePanel([
			product("once", [store("LIDL", [point("2025-04", 100)])]),
			product("latest", [store("LIDL", [point("2026-06", 100)])]),
		]);
		expect(panel?.cards[0].ends.map((e) => e.monthLabel)).toEqual(["Apr 25"]);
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
