import { describe, expect, it } from "vitest";
import {
	describeCount,
	formatAmount,
	formatDateRangeCompact,
	formatReceiptDate,
	formatShareLabel,
} from "~/lib/format";

describe("describeCount", () => {
	it("keeps the noun singular for exactly one", () => {
		expect(describeCount(1, "item")).toBe("1 item");
	});

	it("pluralizes for zero and for more than one", () => {
		expect(describeCount(0, "item")).toBe("0 items");
		expect(describeCount(4, "item")).toBe("4 items");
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

describe("formatReceiptDate", () => {
	it("reads an ISO string's calendar date, not the local timezone", () => {
		expect(formatReceiptDate("2026-09-13T23:00:00.000Z")).toBe(
			"Sun, 13 Sept 2026",
		);
	});

	it("reads a Date in UTC", () => {
		expect(formatReceiptDate(new Date(Date.UTC(2026, 8, 13)))).toBe(
			"Sun, 13 Sept 2026",
		);
	});

	it("drops the year when overridden", () => {
		expect(formatReceiptDate("2026-09-13", { year: undefined })).toBe(
			"Sun 13 Sept",
		);
	});

	it("falls back to 'no date' when it can't parse", () => {
		expect(formatReceiptDate("not-a-date")).toBe("no date");
		expect(formatReceiptDate(new Date(Number.NaN))).toBe("no date");
	});

	it("pads the year to four digits", () => {
		expect(formatReceiptDate("0109-09-01")).toBe("Sun, 1 Sept 0109");
	});
});

describe("formatAmount", () => {
	it("prints cents to two places, with no sign for the currency", () => {
		expect(formatAmount(1_757)).toBe("17.57");
		expect(formatAmount(20)).toBe("0.20");
		expect(formatAmount(123_456)).toBe("1,234.56");
		expect(formatAmount(-300)).toBe("-3.00");
	});
});

describe("formatDateRangeCompact", () => {
	it("collapses whatever the two ends share", () => {
		const at = (y: number, m: number, d: number) => new Date(y, m - 1, d);
		expect(formatDateRangeCompact(at(2026, 9, 1), at(2026, 9, 17))).toBe(
			"1–17 Sept 2026",
		);
		expect(formatDateRangeCompact(at(2026, 7, 1), at(2026, 9, 17))).toBe(
			"1 Jul – 17 Sept 2026",
		);
		expect(formatDateRangeCompact(at(2025, 7, 1), at(2026, 9, 17))).toBe(
			"1 Jul 2025 – 17 Sept 2026",
		);
		expect(formatDateRangeCompact(at(2026, 9, 1), at(2026, 9, 1))).toBe(
			"1 Sept 2026",
		);
	});
});
