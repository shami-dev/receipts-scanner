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
	it("reads the calendar date, not the local timezone", () => {
		expect(formatReceiptDate("2026-08-27T23:00:00.000Z")).toBe("27. Aug. 2026");
	});

	it("falls back to the raw date slice when it can't parse", () => {
		expect(formatReceiptDate("not-a-date")).toBe("not-a-date");
	});
});
