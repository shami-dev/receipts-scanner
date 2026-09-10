import { describe, expect, it } from "vitest";
import {
	annualizeCents,
	computeConcentration,
	DISCRETIONARY_SUBCATEGORIES,
	describeConcentrationKinds,
	describeConcentrationShare,
	describeOpportunityCost,
	describeReceiptBasis,
	discretionaryAnnualCents,
	formatConcentrationSharePercent,
	formatSharePercent,
	opportunityCost,
	type SubcategoryProductSpend,
	subcategoryDiversity,
} from "~/lib/insights";
import { SUBCATEGORIES_BY_CATEGORY } from "~/lib/receipt-taxonomy";

/**
 * Invented product and subcategory strings — the gold corpus is gitignored and
 * holds real purchases.
 */

describe("computeConcentration", () => {
	it("reports an empty group when nothing was spent", () => {
		expect(computeConcentration([])).toEqual({
			totalCents: 0,
			memberCount: 0,
			topName: null,
			topShare: 0,
			effectiveCount: 0,
		});
	});

	it("treats an all-on-one group as one effective member", () => {
		const c = computeConcentration([
			{ id: "a", name: "Bananas", totalCents: 900 },
			{ id: "b", name: "Apples", totalCents: 100 },
		]);
		expect(c.totalCents).toBe(1000);
		expect(c.memberCount).toBe(2);
		expect(c.topName).toBe("Bananas");
		expect(c.topShare).toBeCloseTo(0.9);
		// 1 / (0.9^2 + 0.1^2) = 1 / 0.82
		expect(c.effectiveCount).toBeCloseTo(1 / 0.82);
	});

	it("treats a perfectly even group as N effective members", () => {
		const c = computeConcentration([
			{ id: "a", name: "A", totalCents: 100 },
			{ id: "b", name: "B", totalCents: 100 },
			{ id: "c", name: "C", totalCents: 100 },
			{ id: "d", name: "D", totalCents: 100 },
		]);
		expect(c.topShare).toBeCloseTo(0.25);
		expect(c.effectiveCount).toBeCloseTo(4);
	});

	it("never reports an effective count above the member count", () => {
		// A share that has no exact binary fraction (1/3) makes `sumOfSquares`
		// land just shy of 1/N, which would otherwise push `1 / sumOfSquares`
		// past N.
		const c = computeConcentration([
			{ id: "a", name: "A", totalCents: 100 },
			{ id: "b", name: "B", totalCents: 100 },
			{ id: "c", name: "C", totalCents: 100 },
		]);
		expect(c.effectiveCount).toBeLessThanOrEqual(c.memberCount);
	});

	it("excludes zero- and negative-spend members from every figure", () => {
		const c = computeConcentration([
			{ id: "a", name: "Paid", totalCents: 500 },
			{ id: "b", name: "Free", totalCents: 0 },
			{ id: "c", name: "Refunded", totalCents: -50 },
		]);
		expect(c.memberCount).toBe(1);
		expect(c.topName).toBe("Paid");
		expect(c.topShare).toBe(1);
		expect(c.effectiveCount).toBeCloseTo(1);
	});

	it("returns an empty group when every member nets to zero", () => {
		expect(
			computeConcentration([{ id: "a", name: "Free", totalCents: 0 }]),
		).toEqual({
			totalCents: 0,
			memberCount: 0,
			topName: null,
			topShare: 0,
			effectiveCount: 0,
		});
	});
});

describe("subcategoryDiversity", () => {
	const rows: SubcategoryProductSpend[] = [
		{
			subcategoryId: "PROD:fruits",
			subcategoryName: "Fruits",
			productId: "p1",
			productName: "BANANA KG",
			totalCents: 900,
		},
		{
			subcategoryId: "PROD:fruits",
			subcategoryName: "Fruits",
			productId: "p2",
			productName: "MACA GALA",
			totalCents: 100,
		},
		{
			subcategoryId: "DAIRY:cheese",
			subcategoryName: "Cheese",
			productId: "p3",
			productName: "QUEIJO FLAMENGO",
			totalCents: 300,
		},
	];

	it("rolls product rows up per subcategory, most-spent first", () => {
		const groups = subcategoryDiversity(rows);
		expect(groups.map((g) => g.id)).toEqual(["PROD:fruits", "DAIRY:cheese"]);
		expect(groups[0]).toMatchObject({
			name: "Fruits",
			totalCents: 1000,
		});
		expect(groups[0].concentration.topName).toBe("BANANA KG");
		expect(groups[0].concentration.topShare).toBeCloseTo(0.9);
		expect(groups[1]).toMatchObject({ name: "Cheese", totalCents: 300 });
		expect(groups[1].concentration.memberCount).toBe(1);
	});

	it("computes a group's total and top share on its positive members only", () => {
		const [group] = subcategoryDiversity([
			{
				subcategoryId: "MEAT:fish",
				subcategoryName: "Fish",
				productId: "p1",
				productName: "SALMÃO",
				totalCents: 800,
			},
			{
				subcategoryId: "MEAT:fish",
				subcategoryName: "Fish",
				productId: "p2",
				productName: "BACALHAU (refunded)",
				totalCents: -200,
			},
		]);
		expect(group.totalCents).toBe(800);
		expect(group.concentration.memberCount).toBe(1);
		expect(group.concentration.topName).toBe("SALMÃO");
		expect(group.concentration.topShare).toBe(1);
	});

	it("drops a subcategory whose every line was fully discounted", () => {
		const groups = subcategoryDiversity([
			{
				subcategoryId: "PANTRY:snacks",
				subcategoryName: "Crisps & Savoury Snacks",
				productId: "p9",
				productName: "FREE BAR",
				totalCents: 0,
			},
		]);
		expect(groups).toEqual([]);
	});

	it("returns nothing for no rows", () => {
		expect(subcategoryDiversity([])).toEqual([]);
	});
});

describe("formatConcentrationSharePercent", () => {
	it("rounds an ordinary share to a whole percent", () => {
		const c = computeConcentration([
			{ id: "a", name: "BANANA KG", totalCents: 900 },
			{ id: "b", name: "MACA GALA", totalCents: 100 },
		]);
		expect(formatConcentrationSharePercent(c)).toBe("90");
	});

	it("says <1 rather than 0 when the top product is a sliver", () => {
		const members = [
			{ id: "big", name: "SPREAD", totalCents: 30 },
			...Array.from({ length: 400 }, (_, i) => ({
				id: String(i),
				name: `P${i}`,
				totalCents: 100,
			})),
		];
		expect(formatConcentrationSharePercent(computeConcentration(members))).toBe(
			"<1",
		);
	});
});

describe("describeConcentrationShare", () => {
	it("names the single kind when a subcategory has only one", () => {
		const c = computeConcentration([
			{ id: "a", name: "QUEIJO FLAMENGO", totalCents: 300 },
		]);
		expect(describeConcentrationShare(c)).toBe(
			"100% QUEIJO FLAMENGO — the only kind bought",
		);
	});

	it("gives the top share for a mixed subcategory", () => {
		const c = computeConcentration([
			{ id: "a", name: "BANANA KG", totalCents: 900 },
			{ id: "b", name: "MACA GALA", totalCents: 100 },
		]);
		expect(describeConcentrationShare(c)).toBe("90% BANANA KG");
	});

	it("says <1% rather than 0% when the top product is a sliver", () => {
		const members = [
			{ id: "big", name: "SPREAD", totalCents: 30 },
			...Array.from({ length: 400 }, (_, i) => ({
				id: String(i),
				name: `P${i}`,
				totalCents: 100,
			})),
		];
		expect(describeConcentrationShare(computeConcentration(members))).toBe(
			"<1% P0",
		);
	});

	it("has something to say about an empty group", () => {
		expect(describeConcentrationShare(computeConcentration([]))).toBe(
			"No spend to reflect on",
		);
	});
});

describe("describeConcentrationKinds", () => {
	it("shows one decimal of effective count just below ten kinds", () => {
		const members = Array.from({ length: 9 }, (_, i) => ({
			id: String(i),
			name: `P${i}`,
			totalCents: 100,
		}));
		expect(describeConcentrationKinds(computeConcentration(members))).toBe(
			"9.0 of 9 kinds by spend",
		);
	});

	it("rounds the effective count once it clears ten kinds", () => {
		const members = Array.from({ length: 20 }, (_, i) => ({
			id: String(i),
			name: `P${i}`,
			totalCents: 100,
		}));
		expect(describeConcentrationKinds(computeConcentration(members))).toBe(
			"20 of 20 kinds by spend",
		);
	});

	it("is silent for a single kind or an empty group", () => {
		const single = computeConcentration([
			{ id: "a", name: "QUEIJO FLAMENGO", totalCents: 300 },
		]);
		expect(describeConcentrationKinds(single)).toBe("");
		expect(describeConcentrationKinds(computeConcentration([]))).toBe("");
	});
});

describe("annualizeCents", () => {
	it("scales a partial period up to twelve months", () => {
		expect(annualizeCents(6000, 8)).toBe(9000);
	});

	it("is zero for a non-positive span or spend", () => {
		expect(annualizeCents(6000, 0)).toBe(0);
		expect(annualizeCents(-100, 8)).toBe(0);
	});
});

describe("opportunityCost", () => {
	const spend = [
		{ subcategoryName: "Vegetables", totalCents: 50000 },
		{ subcategoryName: "Crisps & Savoury Snacks", totalCents: 8000 },
		{ subcategoryName: "Biscuits", totalCents: 12000 },
	];

	it("annualises the biggest discretionary subcategory and prices it", () => {
		const o = opportunityCost(spend, 6);
		expect(o).not.toBeNull();
		expect(o?.subcategoryName).toBe("Biscuits");
		// 12000 / 6 * 12 = 24000; 24000 / 1800 = 13.3 -> 13
		expect(o?.annualCents).toBe(24000);
		expect(o?.referenceMonths).toBe(13);
		expect(o?.reference.label).toBe("Claude Pro");
	});

	it("ignores staple subcategories however large", () => {
		expect(
			opportunityCost([{ subcategoryName: "Milk", totalCents: 90000 }], 6),
		).toBeNull();
	});

	it("matches subcategory names case-insensitively", () => {
		const o = opportunityCost(
			[{ subcategoryName: "SOFT DRINKS", totalCents: 6000 }],
			6,
		);
		expect(o?.subcategoryName).toBe("SOFT DRINKS");
	});

	it("stays hidden until enough of the year has elapsed", () => {
		expect(opportunityCost(spend, 2)).toBeNull();
		expect(opportunityCost(spend, 3)).not.toBeNull();
	});

	it("returns null for a reference that costs nothing", () => {
		expect(
			opportunityCost(spend, 6, { label: "Free thing", monthlyCents: 0 }),
		).toBeNull();
	});

	it("only names subcategories that exist in the taxonomy", () => {
		const known = new Set(Object.values(SUBCATEGORIES_BY_CATEGORY).flat());
		for (const name of DISCRETIONARY_SUBCATEGORIES) {
			expect(known.has(name)).toBe(true);
		}
	});

	it("returns null when a year of spend can't cover one reference month", () => {
		expect(
			opportunityCost(
				[{ subcategoryName: "Crisps & Savoury Snacks", totalCents: 400 }],
				12,
			),
		).toBeNull();
	});

	it("skips non-positive spend", () => {
		expect(
			opportunityCost(
				[{ subcategoryName: "Energy & Sports Drinks", totalCents: -500 }],
				6,
			),
		).toBeNull();
	});
});

describe("discretionaryAnnualCents", () => {
	const spend = [
		{ subcategoryName: "Vegetables", totalCents: 50000 },
		{ subcategoryName: "Crisps & Savoury Snacks", totalCents: 8000 },
		{ subcategoryName: "Biscuits", totalCents: 12000 },
		{ subcategoryName: "Energy & Sports Drinks", totalCents: -500 },
	];

	it("annualises every discretionary subcategory and ignores staples", () => {
		// (8000 + 12000) / 6 * 12 = 40000
		expect(discretionaryAnnualCents(spend, 6)).toBe(40000);
	});

	it("is at least the top subcategory's own annual figure", () => {
		const o = opportunityCost(spend, 6);
		expect(discretionaryAnnualCents(spend, 6)).toBeGreaterThanOrEqual(
			o?.annualCents ?? 0,
		);
	});

	it("equals the top subcategory's figure when it's the only discretionary one", () => {
		const oneOnly = [
			{ subcategoryName: "Vegetables", totalCents: 50000 },
			{ subcategoryName: "Crisps & Savoury Snacks", totalCents: 9000 },
		];
		const o = opportunityCost(oneOnly, 6);
		expect(discretionaryAnnualCents(oneOnly, 6)).toBe(o?.annualCents);
	});

	it("is zero for a non-positive span or no discretionary spend", () => {
		expect(discretionaryAnnualCents(spend, 0)).toBe(0);
		expect(
			discretionaryAnnualCents(
				[{ subcategoryName: "Milk", totalCents: 9000 }],
				6,
			),
		).toBe(0);
	});
});

describe("describeOpportunityCost", () => {
	it("pluralises the month count", () => {
		expect(
			describeOpportunityCost({
				subcategoryName: "Biscuits",
				annualCents: 24000,
				referenceMonths: 13,
				reference: { label: "Claude Pro", monthlyCents: 1800 },
			}),
		).toBe("≈ 13 months of Claude Pro");
	});

	it("uses the singular for exactly one month", () => {
		expect(
			describeOpportunityCost({
				subcategoryName: "Crisps & Savoury Snacks",
				annualCents: 2000,
				referenceMonths: 1,
				reference: { label: "Claude Pro", monthlyCents: 1800 },
			}),
		).toBe("≈ 1 month of Claude Pro");
	});
});

describe("formatSharePercent", () => {
	it("rounds an ordinary share to a whole percent", () => {
		expect(formatSharePercent(237, 409)).toBe("58");
	});

	it('reports a share that rounds to zero as "<1" rather than "0"', () => {
		// "0%" next to a non-zero euro figure reads as a bug; "<1%" reads as a
		// measurement.
		expect(formatSharePercent(1, 1000)).toBe("<1");
	});

	it("reports a genuinely empty share as 0", () => {
		expect(formatSharePercent(0, 1000)).toBe("0");
	});

	it("returns 0 rather than NaN when the whole is zero", () => {
		// A period with no spend still renders this line.
		expect(formatSharePercent(0, 0)).toBe("0");
		expect(formatSharePercent(500, 0)).toBe("0");
	});

	it("handles a full share", () => {
		expect(formatSharePercent(409, 409)).toBe("100");
	});
});

describe("describeReceiptBasis", () => {
	it("names a single receipt as a trip, not a pattern", () => {
		// The drill-down used to hide product detail below five receipts. It now
		// shows the figures and says what they rest on instead.
		expect(describeReceiptBasis(1)).toBe(
			"From one receipt — what you bought that trip, not yet a pattern.",
		);
	});

	it("still caveats two receipts", () => {
		expect(describeReceiptBasis(2)).toBe(
			"From 2 receipts — too few to read as a habit yet.",
		);
	});

	it("drops the caveat once there are enough receipts to read", () => {
		expect(describeReceiptBasis(7)).toBe("From 7 receipts.");
	});

	it("says nothing at all when the level is empty in this period", () => {
		// The level already renders "No product purchases here in this period";
		// a receipt-basis note beside that would contradict it.
		expect(describeReceiptBasis(0)).toBe("");
	});
});
