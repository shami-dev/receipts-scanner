import { describe, expect, it } from "vitest";
import { describeCount, formatReceiptDate } from "~/lib/format";

describe("describeCount", () => {
	it("keeps the noun singular for exactly one", () => {
		expect(describeCount(1, "item")).toBe("1 item");
	});

	it("pluralizes for zero and for more than one", () => {
		expect(describeCount(0, "item")).toBe("0 items");
		expect(describeCount(4, "item")).toBe("4 items");
	});
});

describe("formatReceiptDate", () => {
	it("reads an ISO string's calendar date, not the local timezone", () => {
		expect(formatReceiptDate("2026-09-13T23:00:00.000Z")).toBe(
			"So., 13. Sept. 2026",
		);
	});

	it("reads a Date in UTC", () => {
		expect(formatReceiptDate(new Date(Date.UTC(2026, 8, 13)))).toBe(
			"So., 13. Sept. 2026",
		);
	});

	it("drops the year when overridden", () => {
		expect(formatReceiptDate("2026-09-13", { year: undefined })).toBe(
			"So., 13. Sept.",
		);
	});

	it("falls back to 'no date' when it can't parse", () => {
		expect(formatReceiptDate("not-a-date")).toBe("no date");
		expect(formatReceiptDate(new Date(Number.NaN))).toBe("no date");
	});
});
