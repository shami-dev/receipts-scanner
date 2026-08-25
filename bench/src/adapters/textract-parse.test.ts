import { describe, expect, it } from "vitest";
import {
	parseAmountToCents,
	parseQuantity,
	parseReceiptDate,
} from "./textract-parse";

describe("parseAmountToCents", () => {
	it("reads both decimal conventions", () => {
		expect(parseAmountToCents("12,34")).toBe(1234);
		expect(parseAmountToCents("12.34")).toBe(1234);
	});

	it("strips currency symbols and whitespace", () => {
		expect(parseAmountToCents(" €12,34 ")).toBe(1234);
		expect(parseAmountToCents("$ 7.05")).toBe(705);
		expect(parseAmountToCents("12,34 EUR")).toBe(1234);
	});

	it("treats a lone three-digit group as thousands, not a fraction", () => {
		expect(parseAmountToCents("1.234")).toBe(123400);
		expect(parseAmountToCents("1,234")).toBe(123400);
		expect(parseAmountToCents("1.234.567")).toBe(123456700);
	});

	it("takes the last separator as the decimal point when both appear", () => {
		expect(parseAmountToCents("1.234,56")).toBe(123456);
		expect(parseAmountToCents("1,234.56")).toBe(123456);
	});

	it("handles a whole number and a one-digit fraction", () => {
		expect(parseAmountToCents("12")).toBe(1200);
		expect(parseAmountToCents("12,5")).toBe(1250);
	});

	it("carries a negative sign, however the receipt writes it", () => {
		expect(parseAmountToCents("-1,29")).toBe(-129);
		expect(parseAmountToCents("1,29-")).toBe(-129);
	});

	it("returns undefined rather than a guess for text it cannot read", () => {
		expect(parseAmountToCents("")).toBeUndefined();
		expect(parseAmountToCents("n/a")).toBeUndefined();
		// More than two decimals is not a two-decimal currency amount.
		expect(parseAmountToCents("1,2345")).toBeUndefined();
	});
});

describe("parseQuantity", () => {
	it("reads the last separator as a decimal point, three digits included", () => {
		// The rule that differs from money's: 0,652 kg is not 652.
		expect(parseQuantity("0,652")).toBeCloseTo(0.652);
		expect(parseQuantity("1.5")).toBeCloseTo(1.5);
		expect(parseQuantity("2")).toBe(2);
	});

	it("returns undefined for text with no digits", () => {
		expect(parseQuantity("un")).toBeUndefined();
	});
});

describe("parseReceiptDate", () => {
	it("reads ISO dates unchanged", () => {
		expect(parseReceiptDate("2026-01-27")).toBe("2026-01-27");
		expect(parseReceiptDate("2026/01/27")).toBe("2026-01-27");
	});

	it("reads day-first numeric dates in every separator the corpus's locale uses", () => {
		expect(parseReceiptDate("27/01/2026")).toBe("2026-01-27");
		expect(parseReceiptDate("27.01.2026")).toBe("2026-01-27");
		expect(parseReceiptDate("27-01-2026")).toBe("2026-01-27");
		expect(parseReceiptDate("27 01 2026")).toBe("2026-01-27");
	});

	it("lets a component over 12 settle the order by itself", () => {
		// Month-first input still lands correctly, because 27 cannot be a month.
		expect(parseReceiptDate("01/27/2026")).toBe("2026-01-27");
	});

	it("falls back to day-first only when the date is genuinely ambiguous", () => {
		expect(parseReceiptDate("03/04/2026")).toBe("2026-04-03");
	});

	it("expands a two-digit year into this century", () => {
		expect(parseReceiptDate("27/01/26")).toBe("2026-01-27");
	});

	it("ignores a trailing time of day", () => {
		expect(parseReceiptDate("27/01/2026 14:32")).toBe("2026-01-27");
	});

	it("returns undefined for an impossible or unreadable date", () => {
		expect(parseReceiptDate("31/02/2026")).toBeUndefined();
		expect(parseReceiptDate("27/13/2026")).toBeUndefined();
		expect(parseReceiptDate("last Tuesday")).toBeUndefined();
	});
});
