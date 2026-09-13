import { describe, expect, it } from "vitest";
import {
	buildCategoryBreakdown,
	type CategorySpendInput,
	formatShareLabel,
} from "./category-breakdown";
import { UNCATEGORISED } from "./category-visuals";

const row = (
	categoryId: string,
	totalCents: number,
	categoryName = categoryId,
): CategorySpendInput => ({ categoryId, categoryName, totalCents });

describe("buildCategoryBreakdown", () => {
	it("ranks the bars by spend, largest first", () => {
		const { bars } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 500), row("BEVERAGES", 1000), row("DELI", 250)],
			1750,
		);
		expect(bars.map((b) => b.id)).toEqual([
			"BEVERAGES",
			"MEAT_SEAFOOD",
			"DELI",
		]);
	});

	it("breaks a tie by label, whatever order the rows arrived in", () => {
		const { bars } = buildCategoryBreakdown(
			[row("DAIRY", 500), row("BAKERY", 500)],
			1000,
		);
		// "Bakery" sorts before "Dairy & Refrigerated".
		expect(bars.map((b) => b.id)).toEqual(["BAKERY", "DAIRY"]);
	});

	it("leaves out a category with no spend in the period", () => {
		const { bars } = buildCategoryBreakdown(
			[row("BAKERY", 800), row("DELI", 0)],
			800,
		);
		expect(bars.map((b) => b.id)).toEqual(["BAKERY"]);
	});

	it("carries the category's names, glyph id and colour token", () => {
		const { bars } = buildCategoryBreakdown([row("PRODUCE", 800)], 800);
		expect(bars[0]).toMatchObject({
			label: "Produce",
			shortLabel: "Produce",
			categoryId: "PRODUCE",
			colorVar: "--cat-fruit-veg",
			hatched: false,
		});
	});

	it("scales heights to the largest bar and shares to the whole", () => {
		const { bars } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 750), row("BAKERY", 250)],
			1000,
		);
		expect(bars[0]).toMatchObject({ heightFraction: 1, sharePercent: 75 });
		expect(bars[1]?.heightFraction).toBeCloseTo(1 / 3);
		expect(bars[1]?.sharePercent).toBe(25);
	});

	// The bars are only honest if they add up to the total the header prints.
	it("makes up the difference to the paid total with an uncategorised bar", () => {
		const { bars, totalCents } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 1000), row("BAKERY", 500)],
			1750,
		);
		expect(bars.at(-1)).toMatchObject({
			id: UNCATEGORISED.id,
			label: UNCATEGORISED.label,
			shortLabel: UNCATEGORISED.shortLabel,
			categoryId: null,
			cents: 250,
			hatched: true,
		});
		expect(bars.reduce((sum, b) => sum + b.cents, 0)).toBe(totalCents);
		expect(totalCents).toBe(1750);
	});

	// The remainder is not a category, so it is not ranked among them.
	it("puts the remainder last even when it is the largest bar", () => {
		const { bars } = buildCategoryBreakdown([row("MEAT_SEAFOOD", 300)], 1000);
		expect(bars.map((b) => b.id)).toEqual(["MEAT_SEAFOOD", UNCATEGORISED.id]);
		expect(bars[1]?.heightFraction).toBe(1);
		expect(bars[0]?.heightFraction).toBeCloseTo(3 / 7);
	});

	it("adds no remainder bar when the lines account for the whole total", () => {
		const { bars } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 1000), row("BAKERY", 750)],
			1750,
		);
		expect(bars.map((b) => b.id)).not.toContain(UNCATEGORISED.id);
	});

	// A receipt-level discount can leave the lines summing past what was paid.
	// There is no negative bar to draw, so the total moves to the line sum and
	// the bars still reconcile with it.
	it("falls back to the line sum when the lines overshoot the paid total", () => {
		const { bars, totalCents } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 1000), row("BAKERY", 900)],
			1750,
		);
		expect(totalCents).toBe(1900);
		expect(bars.reduce((sum, b) => sum + b.cents, 0)).toBe(1900);
		expect(bars.map((b) => b.id)).not.toContain(UNCATEGORISED.id);
	});

	// A category can net below zero for a period — a deposit refund booked under
	// Drinks. It has no bar, so it must not leave the bars summing past the
	// total the header prints (it used to, through an inflated remainder).
	it("keeps the bars summing to the total when a category nets negative", () => {
		const exact = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 500), row("BEVERAGES", -100)],
			500,
		);
		expect(exact.bars.map((b) => b.id)).toEqual(["MEAT_SEAFOOD"]);
		expect(exact.totalCents).toBe(500);

		const withRemainder = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 500), row("BEVERAGES", -100)],
			700,
		);
		expect(withRemainder.bars.map((b) => [b.id, b.cents])).toEqual([
			["MEAT_SEAFOOD", 500],
			[UNCATEGORISED.id, 200],
		]);

		for (const { bars, totalCents } of [exact, withRemainder]) {
			expect(bars.reduce((sum, b) => sum + b.cents, 0)).toBe(totalCents);
			expect(bars.reduce((sum, b) => sum + b.sharePercent, 0)).toBeCloseTo(100);
		}
	});

	// Written before a vocabulary change: it keeps its stored name, takes its
	// place by spend, and must not wear a live category's hue.
	it("ranks in a category id the taxonomy no longer knows, hatched", () => {
		const { bars } = buildCategoryBreakdown(
			[row("MEAT_SEAFOOD", 1000), row("FRUIT_VEG", 1400, "Produce (old)")],
			2400,
		);
		expect(bars.map((b) => b.id)).toEqual(["FRUIT_VEG", "MEAT_SEAFOOD"]);
		expect(bars[0]).toMatchObject({
			label: "Produce (old)",
			shortLabel: "Produce (old)",
			categoryId: null,
			colorVar: UNCATEGORISED.colorVar,
			hatched: true,
		});
	});

	it("reports no data for a period with no receipts at all", () => {
		expect(buildCategoryBreakdown([], 0)).toMatchObject({
			bars: [],
			totalCents: 0,
			hasData: false,
		});
	});

	// Nothing drawable and nothing paid: the panel's empty state, not an empty chart.
	it("reports no data when every category nets negative and nothing was paid", () => {
		expect(buildCategoryBreakdown([row("BEVERAGES", -100)], 0)).toMatchObject({
			bars: [],
			totalCents: 0,
			hasData: false,
		});
	});

	// Receipts saved with no itemised lines still have a total that was paid.
	it("shows a total with no categorised lines as one uncategorised bar", () => {
		const { bars, hasData } = buildCategoryBreakdown([], 1200);
		expect(hasData).toBe(true);
		expect(bars).toHaveLength(1);
		expect(bars[0]).toMatchObject({
			id: UNCATEGORISED.id,
			cents: 1200,
			sharePercent: 100,
			heightFraction: 1,
		});
	});
});

describe("formatShareLabel", () => {
	it("rounds to a whole percent", () => {
		expect(formatShareLabel(12.4)).toBe("12%");
		expect(formatShareLabel(12.5)).toBe("13%");
		expect(formatShareLabel(1)).toBe("1%");
		expect(formatShareLabel(99)).toBe("99%");
	});

	it("never rounds a real share to 0% or 100%", () => {
		expect(formatShareLabel(0.4)).toBe("<1%");
		expect(formatShareLabel(0.99)).toBe("<1%");
		expect(formatShareLabel(99.6)).toBe(">99%");
	});

	it("prints the exact ends as they are", () => {
		expect(formatShareLabel(0)).toBe("0%");
		expect(formatShareLabel(100)).toBe("100%");
	});
});
