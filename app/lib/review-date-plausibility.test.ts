import { describe, expect, it } from "vitest";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	MIN_TRANSACTION_YEAR,
	summaryDateStatus,
	transactionDateCalendarDay,
	transactionDateInputBounds,
	transactionYearMessage,
} from "./review-date-plausibility";

const NOW = new Date("2026-09-04T12:00:00.000Z");

describe("checkTransactionDatePlausibility", () => {
	it("accepts today's date", () => {
		expect(
			checkTransactionDatePlausibility("2026-09-04T12:00:00", NOW).plausible,
		).toBe(true);
	});

	it("accepts a receipt from a few years back", () => {
		expect(
			checkTransactionDatePlausibility("2023-01-15T12:00:00", NOW).plausible,
		).toBe(true);
	});

	it("rejects the garbled year that prompted this check", () => {
		// The real case: MERCADONA · 13,28 € read correctly, but the date came
		// back as "0309-03-26" instead of "2026-09-03".
		expect(
			checkTransactionDatePlausibility("0309-03-26T19:08:00", NOW).plausible,
		).toBe(false);
	});

	it("rejects a date more than ~5 years in the past", () => {
		expect(
			checkTransactionDatePlausibility("2019-01-01T00:00:00", NOW).plausible,
		).toBe(false);
	});

	it("accepts a date comfortably inside the 5-year window", () => {
		expect(
			checkTransactionDatePlausibility("2022-06-01T00:00:00", NOW).plausible,
		).toBe(true);
	});

	it("accepts a date a day in the future — timezone slop, not a real problem", () => {
		expect(
			checkTransactionDatePlausibility("2026-09-05T12:00:00", NOW).plausible,
		).toBe(true);
	});

	it("rejects a date weeks in the future", () => {
		expect(
			checkTransactionDatePlausibility("2026-10-01T00:00:00", NOW).plausible,
		).toBe(false);
	});

	it("rejects a string that isn't a date at all", () => {
		expect(checkTransactionDatePlausibility("not-a-date", NOW).plausible).toBe(
			false,
		);
	});
});

describe("transactionDateCalendarDay", () => {
	it("recovers the calendar day from a fresh extraction's offset-less string", () => {
		// `extraction-schema.ts`'s regex never puts a `Z` or offset in this
		// string, so `new Date(...)` would parse it as local midnight — this
		// must read the digits themselves, not go through that parse.
		const day = transactionDateCalendarDay("2026-09-03T00:00:00");
		expect(day?.getFullYear()).toBe(2026);
		expect(day?.getMonth()).toBe(8); // 0-indexed: September
		expect(day?.getDate()).toBe(3);
	});

	it("recovers the same calendar day after a date-picker edit", () => {
		// `fromDateInputValue` appends `T12:00:00.000Z` — a different shape,
		// same first 10 characters, so the recovered day must not move.
		const day = transactionDateCalendarDay("2026-09-03T12:00:00.000Z");
		expect(day?.getFullYear()).toBe(2026);
		expect(day?.getMonth()).toBe(8);
		expect(day?.getDate()).toBe(3);
	});

	it("still recovers a garbled year's calendar day — plausibility is a separate check", () => {
		const day = transactionDateCalendarDay("0309-03-26T19:08:00");
		expect(day?.getFullYear()).toBe(309);
		expect(day?.getMonth()).toBe(2);
		expect(day?.getDate()).toBe(26);
	});

	it("returns null for a string with no date prefix", () => {
		expect(transactionDateCalendarDay("not-a-date")).toBeNull();
	});
});

describe("checkTransactionYear", () => {
	it("refuses the garbled year that reaches the dashboard as the first receipt", () => {
		expect(checkTransactionYear("0309-03-26T19:08:00", NOW).inRange).toBe(
			false,
		);
	});

	it("accepts this year", () => {
		expect(checkTransactionYear("2026-09-04T12:00:00", NOW).inRange).toBe(true);
	});

	it("accepts a receipt older than the soft check tolerates", () => {
		// The two tiers are not the same rule at different strengths: 2019 is
		// past the soft check's ~5 years and so warns, but it is a year a
		// receipt can carry, so it still saves.
		expect(
			checkTransactionDatePlausibility("2019-01-01T00:00:00", NOW).plausible,
		).toBe(false);
		expect(checkTransactionYear("2019-01-01T00:00:00", NOW).inRange).toBe(true);
	});

	it("accepts the floor year itself", () => {
		expect(
			checkTransactionYear(`${MIN_TRANSACTION_YEAR}-01-01T00:00:00`, NOW)
				.inRange,
		).toBe(true);
	});

	it("refuses the year below the floor", () => {
		expect(
			checkTransactionYear(`${MIN_TRANSACTION_YEAR - 1}-12-31T00:00:00`, NOW)
				.inRange,
		).toBe(false);
	});

	it("refuses a year beyond the current one", () => {
		expect(checkTransactionYear("2027-06-01T00:00:00", NOW).inRange).toBe(
			false,
		);
	});

	it("accepts New Year's Day from the last days of the year before", () => {
		// The upper bound carries the soft check's two-day future grace, so a
		// receipt bought on 1 January is savable on 31 December in a timezone
		// that has already turned over — the false positive a hard block would
		// otherwise introduce.
		const newYearsEve = new Date("2026-12-31T12:00:00.000Z");
		expect(
			checkTransactionYear("2027-01-01T00:00:00", newYearsEve).inRange,
		).toBe(true);
	});

	it("refuses a string that isn't a date at all", () => {
		expect(checkTransactionYear("not-a-date", NOW).inRange).toBe(false);
		expect(checkTransactionYear("", NOW).inRange).toBe(false);
	});

	it("refuses year-shaped strings that aren't four digits", () => {
		// These all fall outside the bounds anyway, but only by where the
		// bounds happen to sit — `Number("")` is 0 and `Number("-000")` is -0.
		// The shape check is what refuses them on their own terms.
		expect(checkTransactionYear("-0001-01-01T00:00:00", NOW).inRange).toBe(
			false,
		);
		expect(checkTransactionYear("   1-01-01T00:00:00", NOW).inRange).toBe(
			false,
		);
		expect(checkTransactionYear("2e3-01-01T00:00:00", NOW).inRange).toBe(false);
	});

	it("names the range it will accept", () => {
		expect(
			transactionYearMessage(checkTransactionYear("0309-03-26", NOW)),
		).toBe("Enter a transaction date between 2000 and 2026");
	});
});

describe("transactionDateInputBounds", () => {
	it("runs from 1 Jan of the floor year to the local day", () => {
		expect(transactionDateInputBounds(new Date(2026, 2, 5))).toEqual({
			min: "2000-01-01",
			max: "2026-03-05",
		});
	});
});

describe("summaryDateStatus", () => {
	const now = new Date("2026-10-23T12:00:00.000Z");

	it("is an error whenever the year can't be saved", () => {
		const check = checkTransactionYear("3016-08-30T12:00:00.000Z", now);
		expect(summaryDateStatus(true, check)).toBe("error");
	});

	it("warns while the date cue is showing, and clears with it", () => {
		const check = checkTransactionYear("2019-08-30T12:00:00.000Z", now);
		expect(summaryDateStatus(true, check)).toBe("warning");
		expect(summaryDateStatus(false, check)).toBe("ok");
	});
});
