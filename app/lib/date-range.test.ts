import { describe, expect, it } from "vitest";
import {
	describeAverageMonth,
	endOfDay,
	getAllTimeRange,
	getCurrentMonthRange,
	getLastMonthRange,
	getTrailingDaysRange,
	getTrailingMonthsRange,
	getYearToDateRange,
	monthKeyOf,
	monthKeysInRange,
	monthsInRange,
	parseDateParam,
	RANGE_IDS,
	resolveDateRange,
	startOfDay,
	toDateParam,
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

describe("getLastMonthRange", () => {
	it("spans the whole previous calendar month", () => {
		const now = new Date(2026, 7, 21, 10, 0, 0);
		const { from, to, label } = getLastMonthRange(now);
		expect(from).toEqual(new Date(2026, 6, 1, 0, 0, 0, 0));
		expect(to).toEqual(new Date(2026, 6, 31, 23, 59, 59, 999));
		expect(label).toBe("July 2026");
	});

	it("rolls back across the year boundary", () => {
		const now = new Date(2026, 0, 10, 10, 0, 0);
		const { from, to, label } = getLastMonthRange(now);
		expect(from).toEqual(new Date(2025, 11, 1, 0, 0, 0, 0));
		expect(to).toEqual(new Date(2025, 11, 31, 23, 59, 59, 999));
		expect(label).toBe("December 2025");
	});
});

describe("getTrailingDaysRange", () => {
	it("spans a rolling window of the last N days, ending today", () => {
		const now = new Date(2026, 7, 21, 10, 0, 0);
		const { from, to, label } = getTrailingDaysRange(now, 30, "Last 30 days");
		expect(from).toEqual(new Date(2026, 6, 23, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("Last 30 days");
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
	it("spans from Jan 1st to now with a fixed label", () => {
		const now = new Date(2026, 7, 21, 10, 0, 0);
		const { from, to, label } = getYearToDateRange(now);
		expect(from).toEqual(new Date(2026, 0, 1, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("Year to date");
	});
});

describe("toDateParam", () => {
	it("formats a date as a zero-padded local YYYY-MM-DD", () => {
		expect(toDateParam(new Date(2026, 0, 5))).toBe("2026-01-05");
		expect(toDateParam(new Date(2026, 11, 31))).toBe("2026-12-31");
	});
});

describe("RANGE_IDS", () => {
	it("recognises every known range id and nothing else", () => {
		expect(RANGE_IDS.has("current-month")).toBe(true);
		expect(RANGE_IDS.has("last-30-days")).toBe(true);
		expect(RANGE_IDS.has("custom")).toBe(true);
		expect(RANGE_IDS.has("bogus")).toBe(false);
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
		const { from, to, label, periodMonths } = getAllTimeRange(
			firstReceiptDate,
			now,
		);
		expect(from).toEqual(new Date(2025, 3, 12, 0, 0, 0, 0));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("First receipt 12 Apr 2025 — 17 months");
		expect(periodMonths).toBe(17);
	});

	it("uses singular 'month' for a first receipt this month", () => {
		const { label, periodMonths } = getAllTimeRange(new Date(2026, 7, 3), now);
		expect(label).toBe("First receipt 3 Aug 2026 — 1 month");
		expect(periodMonths).toBe(1);
	});

	it("falls back to an empty today when there is no first receipt", () => {
		const { from, to, label, periodMonths } = getAllTimeRange(null, now);
		expect(from).toEqual(startOfDay(now));
		expect(to).toEqual(endOfDay(now));
		expect(label).toBe("All time");
		expect(periodMonths).toBe(1);
	});
});

describe("resolveDateRange", () => {
	const now = new Date(2026, 7, 21, 10, 0, 0);

	it("resolves current-month", () => {
		expect(resolveDateRange("current-month", "", "", now)).toEqual({
			...getCurrentMonthRange(now),
			periodMonths: 1,
		});
	});

	it("resolves last-month as the previous whole calendar month", () => {
		expect(resolveDateRange("last-month", "", "", now)).toEqual({
			...getLastMonthRange(now),
			periodMonths: 1,
		});
	});

	it("resolves last-30-days as a rolling 30-day window", () => {
		expect(resolveDateRange("last-30-days", "", "", now)).toEqual({
			...getTrailingDaysRange(now, 30, "Last 30 days"),
			periodMonths: 1,
		});
	});

	it("resolves 3months, 6months and 12months as trailing calendar months", () => {
		expect(resolveDateRange("3months", "", "", now)).toEqual({
			...getTrailingMonthsRange(now, 3, "Last 3 months"),
			periodMonths: 3,
		});
		expect(resolveDateRange("6months", "", "", now)).toEqual({
			...getTrailingMonthsRange(now, 6, "Last 6 months"),
			periodMonths: 6,
		});
		expect(resolveDateRange("12months", "", "", now)).toEqual({
			...getTrailingMonthsRange(now, 12, "Last 12 months"),
			periodMonths: 12,
		});
	});

	it("resolves year-to-date from Jan 1st with a calendar-month count", () => {
		const range = resolveDateRange("year-to-date", "", "", now);
		expect(range.from).toEqual(new Date(2026, 0, 1, 0, 0, 0, 0));
		expect(range.to).toEqual(endOfDay(now));
		expect(range.label).toBe("Year to date");
		expect(range.periodMonths).toBe(8);
	});

	it("resolves a valid custom range", () => {
		const range = resolveDateRange("custom", "2026-01-05", "2026-01-10", now);
		expect(range.from).toEqual(new Date(2026, 0, 5, 0, 0, 0, 0));
		expect(range.to).toEqual(new Date(2026, 0, 10, 23, 59, 59, 999));
		expect(range.label).toBe("5 Jan 2026 – 10 Jan 2026");
		// ~6 days elapsed → floored to 1.
		expect(range.periodMonths).toBe(1);
	});

	it("gives a custom range a fractional month count from its elapsed span", () => {
		const range = resolveDateRange("custom", "2026-01-01", "2026-03-31", now);
		expect(range.periodMonths).toBeCloseTo(2.957, 2);
	});

	it("falls back to current-month when custom from is after to", () => {
		expect(resolveDateRange("custom", "2026-01-10", "2026-01-05", now)).toEqual(
			{
				...getCurrentMonthRange(now),
				periodMonths: 1,
			},
		);
	});

	it("falls back to current-month when custom dates are missing", () => {
		expect(resolveDateRange("custom", "", "", now)).toEqual({
			...getCurrentMonthRange(now),
			periodMonths: 1,
		});
	});

	it("falls back to current-month when custom dates are invalid", () => {
		expect(resolveDateRange("custom", "not-a-date", "2026-01-05", now)).toEqual(
			{ ...getCurrentMonthRange(now), periodMonths: 1 },
		);
	});

	it("falls back to current-month for an unknown range param", () => {
		expect(resolveDateRange("bogus", "", "", now)).toEqual({
			...getCurrentMonthRange(now),
			periodMonths: 1,
		});
	});
});

describe("describeAverageMonth", () => {
	it("names the window for the short calendar presets", () => {
		expect(describeAverageMonth("current-month", 1)).toBe("This month so far");
		expect(describeAverageMonth("last-month", 1)).toBe("Across last month");
		expect(describeAverageMonth("last-30-days", 1)).toBe(
			"Across the last 30 days",
		);
	});

	it("keeps one decimal for a fractional custom month count", () => {
		expect(describeAverageMonth("custom", 1.4)).toBe("Over 1.4 months");
		expect(describeAverageMonth("custom", 2.96)).toBe("Over 3.0 months");
	});

	it("states whole-month presets without a decimal", () => {
		expect(describeAverageMonth("12months", 12)).toBe("Over 12 months");
		expect(describeAverageMonth("all-time", 1)).toBe("Over 1 month");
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

describe("custom dates outside what a Date can hold", () => {
	const NOW = new Date(2026, 7, 21, 15, 30);
	const thisMonth = resolveDateRange("current-month", "", "", NOW);

	it.each([
		// The last day a `Date` reaches: its end is an Invalid Date.
		["2026-01-01", "+275760-09-13"],
		["-271821-04-20", "2026-01-01"],
		// `Date` reads years 0 to 99 as 19xx.
		["0099-12-31", "0100-01-01"],
		["2026", "2026-01-01"],
		["2026-02-30", "2026-03-05"],
	])("reads %s to %s as this month", (from, to) => {
		expect(resolveDateRange("custom", from, to, NOW)).toEqual(thisMonth);
	});

	it("reads a day the calendar has, and nothing else", () => {
		expect(parseDateParam("2024-02-29")).toEqual(new Date(2024, 1, 29));
		for (const value of ["", "2026-02-29", "2026-1-1", "0099-12-31"]) {
			expect(parseDateParam(value)).toBeUndefined();
		}
	});
});
