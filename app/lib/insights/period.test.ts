import { describe, expect, it } from "vitest";
import {
	dayMonth,
	dayOf,
	latestMonth,
	nearestPeriod,
	periodAge,
	periodName,
	readPeriod,
	weekdayOf,
} from "./period";

const today = dayOf(new Date("2027-01-02"));

describe("readPeriod", () => {
	it("reads a month and a year", () => {
		const month = readPeriod("2028-02");
		expect(month && [dayMonth(month.from), dayMonth(month.to)]).toEqual([
			"1 Feb",
			"29 Feb",
		]);
		const year = readPeriod("2026");
		expect(year && [dayMonth(year.from), dayMonth(year.to)]).toEqual([
			"1 Jan",
			"31 Dec",
		]);
	});

	it("is null for anything else in the address", () => {
		for (const key of [
			"2026-13",
			"2026-1",
			"3months",
			"",
			null,
			"2026-12-01",
		]) {
			expect(readPeriod(key), String(key)).toBeNull();
		}
	});
});

it("names a period, with its year once that isn't this one", () => {
	expect(periodName("2027-01", today)).toBe("January");
	expect(periodName("2026-12", today)).toBe("December 2026");
	expect(periodName("2026", today)).toBe("2026");
	expect(periodAge("2027-01", today)).toBe("This month");
	expect(periodAge("2026-12", today)).toBe("Last month");
	expect(periodAge("2026", today)).toBe("Last year");
	expect(periodAge("2026-10", today)).toBe("Earlier");
	expect(periodAge("2027-03", today)).toBe("Later");
});

it("opens the latest month, not one misread into the future", () => {
	expect(latestMonth(["2026-11", "2026-12", "2062-12"], today)).toBe("2026-12");
	expect(latestMonth(["2062-12"], today)).toBe("2062-12");
	expect(latestMonth([], today)).toBeUndefined();
});

it("offers the last period before an empty one, or else the first after", () => {
	const months = ["2025-11", "2026-03"];
	expect(nearestPeriod("2026-01", months)).toBe("2025-11");
	expect(nearestPeriod("2020-01", months)).toBe("2025-11");
	expect(nearestPeriod("2027", months)).toBe("2026");
});

it("starts the week on Monday", () => {
	expect(weekdayOf(dayOf(new Date("2026-11-02")))).toBe(0);
	expect(weekdayOf(dayOf(new Date("2026-11-01")))).toBe(6);
});
