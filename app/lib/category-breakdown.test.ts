import { describe, expect, it } from "vitest";
import {
	buildCategoryBreakdown,
	type CategorySpendInput,
} from "./category-breakdown";
import { DONUT_RING_ORDER, UNCATEGORISED } from "./category-visuals";

const row = (
	categoryId: string,
	totalCents: number,
	categoryName = categoryId,
): CategorySpendInput => ({ categoryId, categoryName, totalCents });

describe("buildCategoryBreakdown", () => {
	it("puts the slices in ring order, not the order the rows arrived in", () => {
		const { slices } = buildCategoryBreakdown(
			[row("MEAT", 1000), row("DRINKS", 500), row("FISH", 250)],
			1750,
		);
		expect(slices.map((s) => s.id)).toEqual(
			DONUT_RING_ORDER.filter((id) => ["MEAT", "DRINKS", "FISH"].includes(id)),
		);
	});

	it("leaves out a category with no spend in the period", () => {
		const { slices } = buildCategoryBreakdown([row("BAKERY", 800)], 800);
		expect(slices.map((s) => s.id)).toEqual(["BAKERY"]);
	});

	// The ring is only honest if it adds up to the figure printed in its middle.
	it("makes up the difference to the paid total with an uncategorised slice", () => {
		const { slices, totalCents } = buildCategoryBreakdown(
			[row("MEAT", 1000), row("BAKERY", 500)],
			1750,
		);
		const remainder = slices.at(-1);
		expect(remainder).toMatchObject({
			id: UNCATEGORISED.id,
			cents: 250,
			hatched: true,
		});
		expect(slices.reduce((sum, s) => sum + s.cents, 0)).toBe(totalCents);
		expect(totalCents).toBe(1750);
	});

	it("adds no remainder slice when the lines account for the whole total", () => {
		const { slices } = buildCategoryBreakdown(
			[row("MEAT", 1000), row("BAKERY", 750)],
			1750,
		);
		expect(slices.map((s) => s.id)).not.toContain(UNCATEGORISED.id);
	});

	// A receipt-level discount can leave the lines summing past what was paid.
	// There is no negative slice to draw, so the centre moves to the line sum
	// and the ring still reconciles with it.
	it("falls back to the line sum when the lines overshoot the paid total", () => {
		const { slices, totalCents } = buildCategoryBreakdown(
			[row("MEAT", 1000), row("BAKERY", 900)],
			1750,
		);
		expect(totalCents).toBe(1900);
		expect(slices.reduce((sum, s) => sum + s.cents, 0)).toBe(1900);
		expect(slices.map((s) => s.id)).not.toContain(UNCATEGORISED.id);
	});

	// Written before a vocabulary change: it keeps its stored name, and must not
	// wear a live category's hue.
	it("greys out a category id the taxonomy no longer knows", () => {
		const { slices } = buildCategoryBreakdown(
			[row("MEAT", 1000), row("PRODUCE", 400, "PRODUCE")],
			1400,
		);
		expect(slices.at(-1)).toMatchObject({
			id: "PRODUCE",
			label: "PRODUCE",
			colorVar: UNCATEGORISED.colorVar,
			hatched: true,
		});
	});

	it("reports no data for a period with no receipts at all", () => {
		expect(buildCategoryBreakdown([], 0)).toMatchObject({
			slices: [],
			totalCents: 0,
			hasData: false,
		});
	});

	// Receipts saved with no itemised lines still have a total that was paid.
	it("shows a total with no categorised lines as one uncategorised slice", () => {
		const { slices, hasData } = buildCategoryBreakdown([], 1200);
		expect(hasData).toBe(true);
		expect(slices).toHaveLength(1);
		expect(slices[0]).toMatchObject({ id: UNCATEGORISED.id, cents: 1200 });
	});
});
