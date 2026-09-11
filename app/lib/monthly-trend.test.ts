import { describe, expect, it } from "vitest";
import { formatCurrency, formatWholeCurrency } from "~/lib/format";
import {
	axisTicks,
	buildMonthlyTrend,
	getTrendWindow,
	type MonthlySpendRow,
	monthShortLabel,
	TREND_MONTHS,
} from "~/lib/monthly-trend";

const now = new Date(2026, 8, 11); // 11 Sep 2026
const longAgo = new Date(2024, 0, 5);

function row(monthKey: string, totalCents: number): MonthlySpendRow {
	return { monthKey, totalCents, receiptCount: 1 };
}

/** One month in the window — 0 is Oct 2025, 11 is Sep 2026. */
function monthOf(index: number): Date {
	return new Date(2025, 9 + index, 15);
}

/** Every month of the window at `cents`, the current one at `currentCents`. */
function fullYear(cents: number, currentCents = cents): MonthlySpendRow[] {
	return Array.from({ length: TREND_MONTHS }, (_, i) => {
		const d = monthOf(i);
		const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
		return row(key, i === TREND_MONTHS - 1 ? currentCents : cents);
	});
}

const thisMonth = { from: new Date(2026, 8, 1), to: now };

describe("monthShortLabel", () => {
	it("maps a YYYY-MM key to its short month name", () => {
		expect(monthShortLabel("2026-08")).toBe("Aug");
		expect(monthShortLabel("2025-12")).toBe("Dec");
	});
});

describe("getTrendWindow", () => {
	it("is the trailing twelve calendar months ending today", () => {
		const window = getTrendWindow(now);
		expect(window.from).toEqual(new Date(2025, 9, 1));
		expect(window.to.getDate()).toBe(11);
		expect(window.to.getMonth()).toBe(8);
	});
});

describe("axisTicks", () => {
	it("steps in round euros up to the first tick at or above the max", () => {
		expect(axisTicks(39_800)).toEqual([0, 15_000, 30_000, 45_000]);
		expect(axisTicks(45_610)).toEqual([0, 20_000, 40_000, 60_000]);
		expect(axisTicks(140_000)).toEqual([0, 50_000, 100_000, 150_000]);
	});

	it("adds a gridline above a maximum that lands exactly on a step", () => {
		expect(axisTicks(45_000)).toEqual([0, 15_000, 30_000, 45_000, 60_000]);
		expect(axisTicks(3_000)).toEqual([0, 1_000, 2_000, 3_000, 4_000]);
	});

	it("never steps finer than ten euros", () => {
		expect(axisTicks(1_200)).toEqual([0, 1_000, 2_000]);
		expect(axisTicks(1)).toEqual([0, 1_000]);
	});
});

describe("buildMonthlyTrend", () => {
	it("always draws the twelve months of the window, whatever the period", () => {
		const trend = buildMonthlyTrend(
			[row("2026-08", 5_000)],
			thisMonth,
			longAgo,
			now,
		);
		expect(trend.show).toBe(true);
		expect(trend.columns).toHaveLength(12);
		expect(trend.columns[0].label).toBe("Oct");
		expect(trend.columns[11].label).toBe("Sep");
		expect(trend.columns[0].heightFraction).toBe(0);
	});

	it("scales columns against the top tick, not the tallest month", () => {
		const trend = buildMonthlyTrend(
			[row("2026-07", 39_800), row("2026-08", 15_000)],
			thisMonth,
			longAgo,
			now,
		);
		expect(trend.ticks.map((t) => t.cents)).toEqual([
			0, 15_000, 30_000, 45_000,
		]);
		expect(trend.ticks.at(-1)?.fraction).toBe(1);
		expect(trend.ticks[1].label).toBe(formatWholeCurrency(15_000));
		expect(trend.columns[10].heightFraction).toBeCloseTo(15_000 / 45_000);
	});

	it("names each month for its tooltip and marks the current one so far", () => {
		const trend = buildMonthlyTrend(fullYear(1_000), thisMonth, longAgo, now);
		expect(trend.columns[10].title).toBe("August 2026");
		expect(trend.columns[10].valueText).toBe(formatCurrency(1_000));
		expect(trend.columns[10].inProgress).toBe(false);
		expect(trend.columns[11].title).toBe("September 2026 · so far");
		expect(trend.columns[11].inProgress).toBe(true);
	});

	it("prints the year under the first column and under January", () => {
		const trend = buildMonthlyTrend(fullYear(1_000), thisMonth, longAgo, now);
		const years = trend.columns.map((c) => c.yearLabel);
		expect(years[0]).toBe("2025");
		expect(years[3]).toBe("2026"); // Jan
		expect(years.filter(Boolean)).toHaveLength(2);
	});

	describe("average", () => {
		it("leaves the in-progress month out", () => {
			const trend = buildMonthlyTrend(
				fullYear(30_000, 2_000),
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.average?.cents).toBe(30_000);
			expect(trend.average?.label).toBe(`avg ${formatWholeCurrency(30_000)}`);
			expect(trend.average?.description).toBe(
				`Average of 11 complete months: ${formatCurrency(30_000)}`,
			);
		});

		it("leaves out the months before the first receipt, but keeps a quiet month after it", () => {
			const trend = buildMonthlyTrend(
				// First receipt in June; July had no spend at all.
				[row("2026-06", 30_000), row("2026-08", 15_000), row("2026-09", 900)],
				thisMonth,
				new Date(2026, 5, 20),
				now,
			);
			expect(trend.average?.cents).toBe(15_000); // (300 + 0 + 150) / 3
		});

		it("is null until a month has closed", () => {
			const trend = buildMonthlyTrend(
				[row("2026-09", 4_000)],
				thisMonth,
				new Date(2026, 8, 2),
				now,
			);
			expect(trend.show).toBe(true);
			expect(trend.average).toBeNull();
		});
	});

	describe("band", () => {
		const year = fullYear(1_000);

		it("covers the months the selected period touches", () => {
			expect(
				buildMonthlyTrend(year, thisMonth, longAgo, now).band,
			).toMatchObject({ start: 11, end: 11 });
			// Last 30 days straddles a month boundary.
			expect(
				buildMonthlyTrend(
					year,
					{ from: new Date(2026, 7, 13), to: now },
					longAgo,
					now,
				).band,
			).toMatchObject({ start: 10, end: 11 });
		});

		it("clips a period longer than the window to it", () => {
			const trend = buildMonthlyTrend(
				year,
				{ from: longAgo, to: now },
				longAgo,
				now,
			);
			expect(trend.band).toMatchObject({ start: 0, end: 11 });
			expect(trend.metaText).toBe("Last 12 months");
		});

		it("draws none, and says so, for a period before the window", () => {
			const trend = buildMonthlyTrend(
				year,
				{ from: new Date(2024, 2, 1), to: new Date(2024, 4, 31) },
				longAgo,
				now,
			);
			expect(trend.band).toBeNull();
			expect(trend.metaText).toBe(
				"Last 12 months · your period is outside them",
			);
		});
	});

	it("returns the empty state when the window holds no spend", () => {
		const trend = buildMonthlyTrend(
			[row("2024-03", 5_000)],
			thisMonth,
			longAgo,
			now,
		);
		expect(trend.show).toBe(false);
		expect(trend.columns).toEqual([]);
	});
});
