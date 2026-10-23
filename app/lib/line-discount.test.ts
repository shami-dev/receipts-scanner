import { describe, expect, it } from "vitest";
import {
	formatLinePrice,
	lineDiscountCents,
	lineDiscountHint,
} from "~/lib/line-discount";

describe("lineDiscountCents", () => {
	it("reads the discount, treating a missing or negative one as none", () => {
		expect(lineDiscountCents({ discountCents: 40 })).toBe(40);
		expect(lineDiscountCents({})).toBe(0);
		expect(lineDiscountCents({ discountCents: -5 })).toBe(0);
	});
});

describe("formatLinePrice", () => {
	it("prints a plain price for an undiscounted line", () => {
		expect(formatLinePrice(156, 0, "EUR")).toEqual({ priceText: "€1.56" });
	});

	it("shows the amount off under a discounted one", () => {
		expect(formatLinePrice(80, 40, "EUR")).toEqual({
			priceText: "€0.80",
			discountText: "€0.40 off",
		});
	});

	it("reads a fully discounted line as Free", () => {
		expect(formatLinePrice(0, 120, "EUR")).toEqual({
			priceText: "Free",
			discountText: "€1.20 off",
		});
	});

	it("keeps a plain zero for a line with nothing taken off", () => {
		expect(formatLinePrice(0, 0, "EUR").priceText).toBe("€0.00");
	});
});

describe("lineDiscountHint", () => {
	it("explains the total only when there is a discount", () => {
		expect(lineDiscountHint(80, 40, "EUR")).toBe(
			"€1.20 before a €0.40 discount",
		);
		expect(lineDiscountHint(80, 0, "EUR")).toBeUndefined();
	});
});
