import { describe, expect, it } from "vitest";
import {
	endOfDay,
	getCurrentMonthRange,
	getPreviousCalendarMonthRange,
	getYearToDateRange,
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

describe("getPreviousCalendarMonthRange", () => {
	it("spans the full previous calendar month", () => {
		const now = new Date(2026, 7, 21);
		const { from, to, label } = getPreviousCalendarMonthRange(now);
		expect(from).toEqual(new Date(2026, 6, 1, 0, 0, 0, 0));
		expect(to).toEqual(new Date(2026, 6, 31, 23, 59, 59, 999));
		expect(label).toBe("July 2026");
	});

	it("rolls over the year boundary in January", () => {
		const now = new Date(2026, 0, 15);
		const { from, to, label } = getPreviousCalendarMonthRange(now);
		expect(from).toEqual(new Date(2025, 11, 1, 0, 0, 0, 0));
		expect(to).toEqual(new Date(2025, 11, 31, 23, 59, 59, 999));
		expect(label).toBe("December 2025");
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

describe("resolveDateRange", () => {
	const now = new Date(2026, 7, 21, 10, 0, 0);

	it("resolves current-month", () => {
		const range = resolveDateRange("current-month", "", "", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});

	it("resolves month (previous calendar month)", () => {
		const range = resolveDateRange("month", "", "", now);
		expect(range).toEqual(getPreviousCalendarMonthRange(now));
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

	it("resolves 6months as the trailing 180 days", () => {
		const range = resolveDateRange("6months", "", "", now);
		const expectedFrom = new Date(now);
		expectedFrom.setDate(expectedFrom.getDate() - 180);
		expect(range.from).toEqual(startOfDay(expectedFrom));
		expect(range.to).toEqual(endOfDay(now));
		expect(range.label).toBe("Last 6 months");
	});

	it("resolves year as the trailing 365 days", () => {
		const range = resolveDateRange("year", "", "", now);
		const expectedFrom = new Date(now);
		expectedFrom.setDate(expectedFrom.getDate() - 365);
		expect(range.from).toEqual(startOfDay(expectedFrom));
		expect(range.to).toEqual(endOfDay(now));
		expect(range.label).toBe("Last year");
	});

	it("falls back to current-month for an unknown range param", () => {
		const range = resolveDateRange("bogus", "", "", now);
		expect(range).toEqual(getCurrentMonthRange(now));
	});
});
