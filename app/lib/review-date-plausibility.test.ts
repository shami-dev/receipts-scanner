import { describe, expect, it } from "vitest";
import type { ExtractedReceipt } from "./openai.server";
import { createReceiptDraft, draftMatchesExtraction } from "./receipt-draft";
import {
	checkTransactionDatePlausibility,
	checkTransactionYear,
	dateRemark,
	MIN_TRANSACTION_YEAR,
	onSameDay,
	seedWithDateSwap,
	summaryDateStatus,
	swappedYearAndDay,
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

describe("the year-and-day swap", () => {
	it("offers the recent date behind a yy-mm-dd receipt read as dd-mm-yy", () => {
		// Printed 26-08-20 for 20 Aug 2026; read as 26 Aug 2020.
		expect(
			checkTransactionDatePlausibility("2020-08-26T10:15:00", NOW),
		).toEqual({ plausible: false, suggestion: "2026-08-20T10:15:00" });
	});

	it("offers the recent date behind a dd-mm-yy receipt read into the future", () => {
		// Printed 28-08-26 for 28 Aug 2026; read as 26 Aug 2028.
		expect(
			checkTransactionDatePlausibility("2028-08-26T10:15:00", NOW),
		).toEqual({ plausible: false, suggestion: "2026-08-28T10:15:00" });
	});

	it("flags a date inside the 5-year window when it has a swap to offer", () => {
		const result = checkTransactionDatePlausibility("2024-08-26T10:15:00", NOW);
		expect(result).toEqual({
			plausible: false,
			suggestion: "2026-08-24T10:15:00",
		});
	});

	it("keeps the time zone suffix a date-picker edit carries", () => {
		expect(swappedYearAndDay("2020-08-26T12:00:00.000Z", NOW)).toBe(
			"2026-08-20T12:00:00.000Z",
		);
	});

	it("offers nothing for an old receipt whose swap isn't recent", () => {
		expect(
			checkTransactionDatePlausibility("2023-01-15T12:00:00", NOW),
		).toEqual({ plausible: true, suggestion: null });
	});

	it("offers nothing for a date under a year old", () => {
		// 2026-07-20 swaps to 2020-07-26, but a July receipt isn't suspect.
		expect(
			checkTransactionDatePlausibility("2026-07-20T12:00:00", NOW),
		).toEqual({ plausible: true, suggestion: null });
	});

	it("offers nothing for the garbled year whose swap is months back", () => {
		expect(
			checkTransactionDatePlausibility("0309-03-26T19:08:00", NOW),
		).toEqual({ plausible: false, suggestion: null });
	});

	it("offers nothing when the swap changes nothing", () => {
		expect(
			checkTransactionDatePlausibility("2026-09-26T12:00:00", NOW),
		).toEqual({ plausible: false, suggestion: null });
	});

	it("offers nothing when the swap lands on a day the month doesn't have", () => {
		// 2031-06-26 would swap to 31 June.
		expect(
			swappedYearAndDay("2031-06-26T12:00:00", new Date(2026, 6, 15)),
		).toBeNull();
	});

	it("accepts a swap that lands within the future grace", () => {
		// 2005-09-26 swaps to 5 Sep 2026, the day after NOW.
		expect(swappedYearAndDay("2005-09-26T09:00:00", NOW)).toBe(
			"2026-09-05T09:00:00",
		);
	});

	it("never offers a date the check would flag once it's in the field", () => {
		// Local noon, so the offset-less dates below sit the same distance from
		// it in any timezone. 6 Sep at 23:00 is two calendar days on, but past
		// the two-day grace as an instant: offering it would only bring the cue
		// straight back.
		const now = new Date(2026, 8, 4, 12, 0);
		expect(swappedYearAndDay("2006-09-26T23:00:00", now)).toBeNull();
		expect(swappedYearAndDay("2006-09-26T00:00:00", now)).toBe(
			"2026-09-06T00:00:00",
		);
		expect(
			checkTransactionDatePlausibility("2026-09-06T00:00:00", now).plausible,
		).toBe(true);
	});

	it("gives the swapped year now's century", () => {
		expect(swappedYearAndDay("2120-08-26T12:00:00", NOW)).toBe(
			"2026-08-20T12:00:00",
		);
	});

	it("returns null for a string with no date in it", () => {
		expect(swappedYearAndDay("not-a-date", NOW)).toBeNull();
	});
});

describe("seedWithDateSwap", () => {
	function extractedOn(transactionDate: string): ExtractedReceipt {
		return {
			store: { name: "MERCADONA", address: null },
			receipt: {
				transactionDate,
				totalPaidCents: 1943,
				currency: "EUR",
				items: [],
			},
		};
	}

	it("starts the form on the swapped reading and remembers the read one", () => {
		// Printed 26-08-20 for 20 Aug 2026; read as 26 Aug 2020.
		const extracted = extractedOn("2020-08-26T10:15:00");
		const { seed, swap } = seedWithDateSwap(extracted, NOW);
		expect(seed.receipt.transactionDate).toBe("2026-08-20T10:15:00");
		expect(swap).toEqual({
			read: "2020-08-26T10:15:00",
			suggested: "2026-08-20T10:15:00",
		});
		// The rest of the extraction is untouched, and so is the original.
		expect(seed.receipt.totalPaidCents).toBe(1943);
		expect(extracted.receipt.transactionDate).toBe("2020-08-26T10:15:00");
	});

	it("seeds a draft that reads as untouched", () => {
		// The unsaved-changes guard compares against the seed, so a review left
		// alone on the swapped date must not ask before leaving.
		const { seed } = seedWithDateSwap(extractedOn("2020-08-26T10:15:00"), NOW);
		expect(draftMatchesExtraction(createReceiptDraft(seed), seed)).toBe(true);
	});

	it("leaves a plausible date alone", () => {
		const extracted = extractedOn("2026-09-01T10:15:00");
		expect(seedWithDateSwap(extracted, NOW)).toEqual({
			seed: extracted,
			swap: null,
		});
	});

	it("leaves an implausible date with no swap to offer alone", () => {
		const extracted = extractedOn("0309-08-27T12:00:00");
		expect(seedWithDateSwap(extracted, NOW).swap).toBeNull();
	});
});

describe("onSameDay", () => {
	it("matches a re-picked day whatever time it carries", () => {
		expect(onSameDay("2026-08-20T10:15:00", "2026-08-20T12:00:00.000Z")).toBe(
			true,
		);
	});

	it("tells different days apart", () => {
		expect(onSameDay("2026-08-20T10:15:00", "2026-08-21T10:15:00")).toBe(false);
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

describe("dateRemark", () => {
	const now = new Date("2026-12-31T12:00:00Z");

	it.each([
		["2062-12-27", "27/12/2062 is in the future."],
		["2009-03-08", "08/03/2009 is 17 years ago."],
		["2025-12-26", "26/12/2025 is 1 year ago."],
		["2026-02-01", "01/02/2026 is a while ago."],
		["0309-08-27T19:08:39", "27/08/0309 is 1717 years ago."],
		["not a date", "The scan couldn't read one."],
	])("says what is odd about %s", (date, remark) => {
		expect(dateRemark(date, now)).toBe(remark);
	});
});
