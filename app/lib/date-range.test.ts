import { describe, expect, it } from "vitest";
import {
	endOfDay,
	getAllTimeRange,
	getCurrentMonthRange,
	getTrailingMonthsRange,
	getYearToDateRange,
	monthKeyOf,
	monthKeysInRange,
	monthsInRange,
	resolveDateRange,
	startOfDay,
} from "~/lib/date-range";

describe("startOfDay / endOfDay", () => {
	it("clamps to the start and end of the given local day", () => {
		const d = new Date(2026, 2, 15, 13, 45, 30);
		expect(startOfDay(d)).toEqual(new Date(2026, 2, 15, 0, 0, 0, 0));
		expect(endOfDay(d)).toEqual(new Date(2026, 2, 15, 23, 59, 59, 999));
	});
});

describe("getCurrentMonthRange", () => {
	it("spans from the 1st of the month to now", () => {
		const now = new Date(2026, 7, 21, 10, 0, 0);
		const { from, to, label } = getCurrentMonthRange(now);
		expect(from).toEqual(new Date(2026, 7, 1, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("August 2026");
	});
});

describe("getTrailingMonthsRange", () => {
	const now = new Date(2026, 7, 21, 10, 0, 0);

	it("spans the trailing N calendar months, ending today", () => {
		const { from, to, label } = getTrailingMonthsRange(now, 3, "Last 3 months");
		expect(from).toEqual(new Date(2026, 5, 1, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("Last 3 months");
	});

	it("rolls over the year boundary", () => {
		const { from } = getTrailingMonthsRange(now, 12, "Last 12 months");
		expect(from).toEqual(new Date(2025, 8, 1, 0, 0, 0, 0));
	});
});

describe("getYearToDateRange", () => {
	it("spans from Jan 1st to now", () => {
		const now = new Date(2026, 7, 21, 10, 0, 0);
		const { from, to } = getYearToDateRange(now);
		expect(from).toEqual(new Date(2026, 0, 1, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
	});
});

describe("monthsInRange", () => {
	it("counts a same-month range as 1", () => {
		expect(monthsInRange(new Date(2026, 7, 1), new Date(2026, 7, 21))).toBe(1);
	});

	it("counts inclusive calendar months across a year boundary", () => {
		expect(monthsInRange(new Date(2025, 8, 1), new Date(2026, 7, 21))).toBe(12);
	});

	it("floors at 1 even for a reversed range", () => {
		expect(monthsInRange(new Date(2026, 7, 21), new Date(2026, 0, 1))).toBe(1);
	});
});

describe("getAllTimeRange", () => {
	const now = new Date(2026, 7, 21, 10, 0, 0);

	it("spans from the first receipt to now with a descriptive label", () => {
		const firstReceiptDate = new Date(2025, 3, 12);
		const { from, to, label } = getAllTimeRange(firstReceiptDate, now);
		expect(from).toEqual(new Date(2025, 3, 12, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("First receipt Apr 12, 2025 — 17 months");
	});

	it("uses singular 'month' for a first receipt this month", () => {
		const { label } = getAllTimeRange(new Date(2026, 7, 3), now);
		expect(label).toBe("First receipt Aug 3, 2026 — 1 month");
	});

	it("falls back to an empty today when there is no first receipt", () => {
		const { from, to, label } = getAllTimeRange(null, now);
		expect(from).toEqual(startOfDay(now));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("All time");
	});
});

describe("resolveDateRange", () => {
	const now = new Date(2026, 7, 21, 10, 0, 0);

	it("resolves current-month", () => {
		const range = resolveDateRange("current-month", "", "", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});

	it("resolves 3months, 6months and 12months as trailing calendar months", () => {
		expect(resolveDateRange("3months", "", "", now)).toEqual(
			getTrailingMonthsRange(now, 3, "Last 3 months"),
		);
		expect(resolveDateRange("6months", "", "", now)).toEqual(
			getTrailingMonthsRange(now, 6, "Last 6 months"),
		);
		expect(resolveDateRange("12months", "", "", now)).toEqual(
			getTrailingMonthsRange(now, 12, "Last 12 months"),
		);
	});

	it("resolves a valid custom range", () => {
		const range = resolveDateRange("custom", "2026-01-05", "2026-01-10", now);
		expect(range.from).toEqual(new Date(2026, 0, 5, 0, 0, 0, 0));
		expect(range.to).toEqual(new Date(2026, 0, 10, 23, 59, 59, 999));
		expect(range.label).toBe("Jan 5, 2026 – Jan 10, 2026");
	});

	it("falls back to current-month when custom from is after to", () => {
		const range = resolveDateRange("custom", "2026-01-10", "2026-01-05", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});

	it("falls back to current-month when custom dates are missing", () => {
		const range = resolveDateRange("custom", "", "", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});

	it("falls back to current-month when custom dates are invalid", () => {
		const range = resolveDateRange("custom", "not-a-date", "2026-01-05", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});

	it("falls back to current-month for an unknown range param", () => {
		const range = resolveDateRange("bogus", "", "", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});
});

describe("monthKeyOf", () => {
	it("formats a date as a zero-padded YYYY-MM local-time key", () => {
		expect(monthKeyOf(new Date(2026, 0, 5, 23, 30))).toBe("2026-01");
		expect(monthKeyOf(new Date(2025, 11, 31))).toBe("2025-12");
	});
});

describe("monthKeysInRange", () => {
	it("returns one key for a same-month range", () => {
		expect(
			monthKeysInRange(new Date(2026, 7, 1), new Date(2026, 7, 21, 23, 59)),
		).toEqual(["2026-08"]);
	});

	it("lists every month a range touches, inclusive and across a year boundary", () => {
		expect(
			monthKeysInRange(new Date(2025, 10, 15), new Date(2026, 1, 2)),
		).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
	});

	it("covers a full trailing-12-month window", () => {
		const keys = monthKeysInRange(new Date(2025, 8, 1), new Date(2026, 7, 31));
		expect(keys).toHaveLength(12);
		expect(keys[0]).toBe("2025-09");
		expect(keys[11]).toBe("2026-08");
	});
});
