import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { sizeSuggestions, unlikelySize } from "~/lib/size-help";

const line = (
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem => {
	const totalPriceCents = overrides.totalPriceCents ?? 200;
	return {
		rawName: "PRODUTO",
		category: "DAIRY",
		subcategory: "Cheese",
		productType: "",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: null,
		grossPriceCents: totalPriceCents,
		discountCents: 0,
		totalPriceCents,
		taxClass: "A",
		taxRatePercent: 6,
		pantryRelevant: true,
		...overrides,
	};
};
const water = { category: "BEVERAGES", subcategory: "Water" } as const;
const eggs = { subcategory: "Eggs" };

describe("sizeSuggestions", () => {
	it.each([
		["180", {}, ["180 g", "180 ml", "180 pieces"]],
		["1.5", {}, ["1.5 kg", "1.5 l"]],
		["1,5", water, ["1.5 l", "1.5 kg"]],
		["330", water, ["330 ml", "330 g", "330 pieces"]],
		["2", {}, ["2 kg", "2 l", "2 pieces"]],
		["12", eggs, ["12 pieces", "12 g", "12 ml"]],
		// More than anyone would count.
		["1500", water, ["1500 ml", "1500 g"]],
		// Sold by weight, so only weights.
		["0.514", { unit: "kg" as const }, ["0.514 kg"]],
		["514", { unit: "kg" as const }, ["514 g"]],
	])("offers units for %s", (text, overrides, sizes) => {
		expect(sizeSuggestions(text, line(overrides))).toEqual(sizes);
	});

	it("offers nothing once there is a unit, or no amount at all", () => {
		for (const text of ["", "180 g", "180 k", "6 × 1.5", "0", "a tub"]) {
			expect(sizeSuggestions(text, line())).toEqual([]);
		}
	});
});

describe("unlikelySize", () => {
	const check = (packSize: string, overrides = {}) =>
		unlikelySize(line({ packSize, ...overrides }), "EUR");

	it("points at a unit a thousand times too large", () => {
		expect(check("180 kg")).toEqual({
			message: "Only €0.01 per kg",
			suggestion: "180 g",
		});
		expect(check("500 l")).toEqual({
			message: "Less than €0.01 per l",
			suggestion: "500 ml",
		});
		expect(check("50 l", { ...water, totalPriceCents: 100 })?.suggestion).toBe(
			"50 cl",
		);
	});

	it("points at more than one pack holds, whatever it costs", () => {
		const oil = { subcategory: "Sauces, Oils & Vinegar", totalPriceCents: 899 };
		expect(check("75 l", oil)?.suggestion).toBe("75 cl");
		expect(check("5 l", { ...oil, totalPriceCents: 4000 })).toBeNull();
		// A bin bag holds that, and isn't food.
		const bags = { category: "OTHER" as const, subcategory: "Not Food" };
		expect(check("50 l", bags)).toBeNull();
	});

	it("points at a unit a thousand times too small", () => {
		expect(check("1 ml", water)).toEqual({
			message: "€2,000.00 per l is high",
			suggestion: "1 l",
		});
		const cheap = { ...water, totalPriceCents: 60 };
		expect(check("1.5 ml", cheap)?.suggestion).toBe("1.5 l");
	});

	it("checks a weight the same way", () => {
		const weighed = line({ unit: "kg", quantity: 514 });
		expect(unlikelySize(weighed, "EUR")?.suggestion).toBe("514 g");
	});

	it("stays quiet on ordinary and merely unusual sizes", () => {
		expect(check("180 g")).toBeNull();
		expect(check("")).toBeNull();
		expect(check("12 pieces")).toBeNull();
		// The cheapest things sold, in the largest packs.
		expect(check("7 l", { ...water, totalPriceCents: 70 })).toBeNull();
		expect(check("25 kg", { totalPriceCents: 500 })).toBeNull();
		// Dear, and right.
		const spice = { category: "PANTRY", subcategory: "Spices & Herbs" };
		expect(check("1 g", { ...spice, totalPriceCents: 500 })).toBeNull();
		expect(check("30 g", { totalPriceCents: 500 })).toBeNull();
	});

	it("isn't fooled by a discount", () => {
		const almostFree = { grossPriceCents: 200, discountCents: 199 };
		expect(check("1 kg", { ...almostFree, totalPriceCents: 1 })).toBeNull();
	});
});
