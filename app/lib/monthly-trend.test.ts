import { describe, expect, it } from "vitest";
import { formatCurrency, formatWholeCurrency } from "~/lib/format";
import {
	axisTicks,
	buildMonthlyTrend,
	getTrendWindow,
	type MonthlySpendRow,
	type TrendSlot,
} from "~/lib/monthly-trend";

const now = new Date(2026, 8, 11); // 11 Sep 2026
const longAgo = new Date(2020, 0, 5);

function row(monthKey: string, totalCents = 1_000): MonthlySpendRow {
	return { monthKey, totalCents, receiptCount: 1 };
}

/** A row for every month `from`–`to` (`YYYY-MM`, inclusive), less `skip`. */
function months(
	from: string,
	to: string,
	{ skip = [], cents = 1_000 }: { skip?: string[]; cents?: number } = {},
): MonthlySpendRow[] {
	const index = (key: string) => {
		const [year, month] = key.split("-").map(Number);
		return year * 12 + month - 1;
	};
	const rows: MonthlySpendRow[] = [];
	for (let i = index(from); i <= index(to); i++) {
		const key = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
		if (!skip.includes(key)) rows.push(row(key, cents));
	}
	return rows;
}

/** Whole calendar months, 1-based: `period(2024, 3, 2024, 5)` is Mar–May 2024. */
function period(
	fromYear: number,
	fromMonth: number,
	toYear: number,
	toMonth: number,
) {
	return {
		from: new Date(fromYear, fromMonth - 1, 1),
		to: new Date(toYear, toMonth, 0, 23, 59, 59, 999),
	};
}

const thisMonth = { from: new Date(2026, 8, 1), to: now };
const lastMonth = period(2026, 8, 2026, 8);

/** A slot as its id, or a gap as its title — the shape a fold test reads. */
const shape = (slots: TrendSlot[]) =>
	slots.map((slot) => (slot.kind === "gap" ? slot.title : slot.id));
const wideLabels = (slots: TrendSlot[]) =>
	slots.map((slot) => slot.axis.wide?.label ?? null);
const narrowLabels = (slots: TrendSlot[]) =>
	slots.map((slot) => slot.axis.narrow?.label ?? null);
const wideYears = (slots: TrendSlot[]) =>
	slots.map((slot) => slot.axis.wide?.year ?? null);

describe("getTrendWindow", () => {
	it("is the twelve months ending at this month for This month", () => {
		const window = getTrendWindow(thisMonth, longAgo, now);
		expect(window).toMatchObject({
			granularity: "month",
			startKey: "2025-10",
			endKey: "2026-09",
			shortenedByFirstReceipt: false,
		});
		expect(window?.from).toEqual(new Date(2025, 9, 1));
		expect(window?.to).toEqual(new Date(2026, 8, 11, 23, 59, 59, 999));
	});

	it("ends at the period's last month for Last month", () => {
		const window = getTrendWindow(lastMonth, longAgo, now);
		expect(window).toMatchObject({ startKey: "2025-09", endKey: "2026-08" });
		expect(window?.to).toEqual(new Date(2026, 7, 31, 23, 59, 59, 999));
	});

	it("starts at the first receipt when that is inside the twelve months", () => {
		expect(
			getTrendWindow(period(2024, 3, 2024, 5), new Date(2024, 0, 20), now),
		).toMatchObject({
			granularity: "month",
			startKey: "2024-01",
			endKey: "2024-05",
			shortenedByFirstReceipt: true,
		});
		expect(getTrendWindow(thisMonth, new Date(2026, 7, 3), now)).toMatchObject({
			startKey: "2026-08",
			endKey: "2026-09",
		});
	});

	it("widens to a selection longer than twelve months", () => {
		expect(
			getTrendWindow(period(2025, 1, 2026, 8), longAgo, now),
		).toMatchObject({
			granularity: "month",
			startKey: "2025-01",
			endKey: "2026-08",
		});
	});

	it("stays monthly at 24 months and goes quarterly at 25", () => {
		expect(
			getTrendWindow({ from: new Date(2024, 9, 1), to: now }, longAgo, now),
		).toMatchObject({ granularity: "month", startKey: "2024-10" });
		expect(
			getTrendWindow({ from: new Date(2024, 8, 1), to: now }, longAgo, now),
		).toMatchObject({
			granularity: "quarter",
			startKey: "2024-07",
			endKey: "2026-09",
		});
	});

	it("counts All time in whole quarters from the first receipt's", () => {
		const first = new Date(2023, 8, 3);
		expect(getTrendWindow({ from: first, to: now }, first, now)).toMatchObject({
			granularity: "quarter",
			startKey: "2023-07",
			endKey: "2026-09",
			// July is before the September first receipt — the quarter's start —
			// but the period spans three years, so no lead-in was cut short.
			shortenedByFirstReceipt: false,
		});
	});

	it("snaps a quarterly window's end to its quarter's, but never past now", () => {
		const window = getTrendWindow(period(2023, 1, 2025, 8), longAgo, now);
		expect(window).toMatchObject({ startKey: "2023-01", endKey: "2025-09" });
		expect(window?.to).toEqual(new Date(2025, 8, 30, 23, 59, 59, 999));

		const august = new Date(2026, 7, 20);
		expect(
			getTrendWindow(period(2024, 1, 2026, 8), longAgo, august),
		).toMatchObject({ startKey: "2024-01", endKey: "2026-08" });
	});

	it("clamps a period that runs past today to today", () => {
		const window = getTrendWindow(period(2026, 9, 2026, 12), longAgo, now);
		expect(window).toMatchObject({ startKey: "2025-10", endKey: "2026-09" });
		expect(window?.to).toEqual(new Date(2026, 8, 11, 23, 59, 59, 999));
	});

	it("is null for a period that ends before the first receipt", () => {
		expect(
			getTrendWindow(period(2023, 3, 2023, 5), new Date(2024, 0, 20), now),
		).toBeNull();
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
	describe("the window, band and meta for each kind of period", () => {
		it("This month: a year of columns, the band on the last", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09"),
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.show).toBe(true);
			expect(shape(trend.slots)).toHaveLength(12);
			expect(trend.slots[0].id).toBe("2025-10");
			expect(trend.band).toEqual({ start: 11, end: 11, label: "your period" });
			expect(trend.metaText).toBe("October 2025 – September 2026");
			expect(trend.chartLabel).toBe(
				"Spend per month, October 2025 – September 2026",
			);
		});

		it("Last month: the band on August, nothing in progress", () => {
			const trend = buildMonthlyTrend(
				months("2025-09", "2026-08"),
				lastMonth,
				longAgo,
				now,
			);
			expect(trend.slots.at(-1)?.id).toBe("2026-08");
			expect(trend.band).toMatchObject({ start: 11, end: 11 });
			expect(trend.slots.some((s) => s.kind === "bucket" && s.inProgress)).toBe(
				false,
			);
		});

		it("an old custom range: from the first receipt, the band on the range", () => {
			const trend = buildMonthlyTrend(
				months("2024-01", "2024-05"),
				period(2024, 3, 2024, 5),
				new Date(2024, 0, 20),
				now,
			);
			expect(shape(trend.slots)).toEqual([
				"2024-01",
				"2024-02",
				"2024-03",
				"2024-04",
				"2024-05",
			]);
			expect(trend.band).toMatchObject({ start: 2, end: 4 });
			expect(trend.metaText).toBe("January – May 2024");
		});

		it("a 20-month range: 20 columns and no band, since it would shade them all", () => {
			const trend = buildMonthlyTrend(
				months("2025-01", "2026-08"),
				period(2025, 1, 2026, 8),
				longAgo,
				now,
			);
			expect(trend.slots).toHaveLength(20);
			expect(trend.band).toBeNull();
			expect(trend.metaText).toBe("January 2025 – August 2026");
		});

		it("All time past two years: quarters, the last one in progress", () => {
			const first = new Date(2023, 8, 3);
			const trend = buildMonthlyTrend(
				months("2023-09", "2026-09"),
				{ from: first, to: now },
				first,
				now,
			);
			expect(trend.slots).toHaveLength(13);
			expect(trend.slots[0]).toMatchObject({
				kind: "bucket",
				title: "Q3 2023",
			});
			expect(trend.slots.at(-1)).toMatchObject({
				title: "Q3 2026 · so far",
				inProgress: true,
			});
			expect(trend.band).toBeNull();
			expect(trend.metaText).toBe("Q3 2023 – Q3 2026 · by quarter");
			expect(trend.chartLabel).toBe("Spend per quarter, Q3 2023 – Q3 2026");
		});

		it("a new user: the months since the first receipt", () => {
			const trend = buildMonthlyTrend(
				months("2026-08", "2026-09"),
				thisMonth,
				new Date(2026, 7, 3),
				now,
			);
			expect(shape(trend.slots)).toEqual(["2026-08", "2026-09"]);
			expect(trend.band).toMatchObject({ start: 1, end: 1 });
			expect(trend.metaText).toBe("August – September 2026");
		});
	});

	describe("empty state", () => {
		it("for a period that ends before the first receipt", () => {
			const trend = buildMonthlyTrend(
				months("2026-08", "2026-09"),
				period(2026, 1, 2026, 1),
				new Date(2026, 7, 3),
				now,
			);
			expect(trend.show).toBe(false);
			expect(trend.slots).toEqual([]);
			expect(trend.emptyText).toBe(
				"Your first receipt comes after this period.",
			);
		});

		it("for a window without a receipt in it", () => {
			const trend = buildMonthlyTrend(
				[row("2024-03", 5_000)],
				thisMonth,
				new Date(2024, 2, 5),
				now,
			);
			expect(trend.show).toBe(false);
			expect(trend.emptyText).toBe(
				"No receipts in October 2025 – September 2026.",
			);
		});
	});

	it("scales columns against the top tick, not the tallest month", () => {
		const trend = buildMonthlyTrend(
			[row("2026-07", 39_800), row("2026-08", 15_000)],
			thisMonth,
			new Date(2026, 6, 1),
			now,
		);
		expect(trend.ticks.map((t) => t.cents)).toEqual([
			0, 15_000, 30_000, 45_000,
		]);
		expect(trend.ticks.at(-1)?.fraction).toBe(1);
		expect(trend.ticks[1].label).toBe(formatWholeCurrency(15_000));
		expect(trend.slots[1]).toMatchObject({
			valueText: formatCurrency(15_000),
			compactValueText: formatWholeCurrency(15_000),
			heightFraction: 15_000 / 45_000,
		});
	});

	it('gives a bucket\'s link its bare period name, no year or "so far"', () => {
		const month = buildMonthlyTrend(
			months("2025-10", "2026-09"),
			thisMonth,
			longAgo,
			now,
		);
		expect(month.slots[0]).toMatchObject({ title: "October 2025" });
		expect(month.slots[0]).toMatchObject({ monthLabel: "October" });
		expect(month.slots.at(-1)).toMatchObject({
			title: "September 2026 · so far",
			monthLabel: "September",
		});

		const first = new Date(2023, 8, 3);
		const quarter = buildMonthlyTrend(
			months("2023-09", "2026-09"),
			{ from: first, to: now },
			first,
			now,
		);
		expect(quarter.slots.at(-1)).toMatchObject({
			title: "Q3 2026 · so far",
			monthLabel: "Q3",
		});
	});

	describe("folds", () => {
		it("folds two empty months into one gap slot", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", { skip: ["2026-02", "2026-03"] }),
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.slots).toHaveLength(11);
			expect(trend.slots[4]).toMatchObject({
				kind: "gap",
				title: "Feb – Mar 2026",
				buckets: 2,
			});
			expect(trend.slots[4].axis.wide?.label).toBe("Feb–Mar");
			expect(trend.slots[4].axis.narrow?.label).toBe("F–M");
			// Folded slots move the band with them.
			expect(trend.band).toMatchObject({ start: 10, end: 10 });
		});

		it("keeps a single empty month as a zero column", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", { skip: ["2026-02"] }),
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.slots).toHaveLength(12);
			expect(trend.slots[4]).toMatchObject({
				kind: "bucket",
				id: "2026-02",
				heightFraction: 0,
			});
		});

		it("folds a run across New Year, and carries the year it ends in", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", {
					skip: ["2025-11", "2025-12", "2026-01", "2026-02"],
				}),
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.slots[1]).toMatchObject({
				kind: "gap",
				title: "Nov 2025 – Feb 2026",
				buckets: 4,
			});
			expect(trend.slots[1].axis.wide).toEqual({
				label: "Nov–Feb",
				compact: "N–F",
				year: "2026",
			});
			// Only the wide label needs a fallback; the narrow one is the initials.
			expect(trend.slots[1].axis.narrow).toEqual({
				label: "N–F",
				compact: null,
				year: "2026",
			});
		});

		it("never folds the in-progress month", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", {
					skip: ["2026-07", "2026-08", "2026-09"],
				}),
				// The whole window, so there is no band edge to split the run at.
				period(2025, 10, 2026, 9),
				longAgo,
				now,
			);
			expect(shape(trend.slots).slice(-2)).toEqual([
				"Jul – Aug 2026",
				"2026-09",
			]);
			expect(trend.slots.at(-1)).toMatchObject({ inProgress: true });
		});

		it("splits a run where the band starts, so the band covers whole slots", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", {
					skip: ["2026-05", "2026-06", "2026-07", "2026-08"],
				}),
				{ from: new Date(2026, 6, 1), to: now },
				longAgo,
				now,
			);
			expect(shape(trend.slots).slice(-3)).toEqual([
				"May – Jun 2026",
				"Jul – Aug 2026",
				"2026-09",
			]);
			expect(trend.band).toMatchObject({ start: 8, end: 9 });
		});

		it("folds at the start and at the end of the window", () => {
			const trend = buildMonthlyTrend(
				months("2026-01", "2026-05"),
				period(2025, 9, 2026, 8),
				longAgo,
				now,
			);
			expect(shape(trend.slots)).toEqual([
				"Sep – Dec 2025",
				"2026-01",
				"2026-02",
				"2026-03",
				"2026-04",
				"2026-05",
				"Jun – Aug 2026",
			]);
		});

		it("folds quarters the same way", () => {
			const first = new Date(2023, 8, 3);
			const trend = buildMonthlyTrend(
				[...months("2023-09", "2023-12"), ...months("2025-01", "2026-09")],
				{ from: first, to: now },
				first,
				now,
			);
			expect(trend.slots[2]).toMatchObject({
				kind: "gap",
				title: "Q1 – Q4 2024",
				buckets: 4,
			});
			expect(trend.slots[2].axis.wide?.label).toBe("Q1–Q4");
			expect(trend.slots[2].axis.narrow?.label).toBe("Q1–4");
			// The folded 2024 gives way to the 2025 under the Q1 right after it.
			expect(
				trend.slots.slice(2, 4).map((slot) => slot.axis.narrow?.year),
			).toEqual([null, "2025"]);
		});
	});

	describe("average", () => {
		it("leaves the in-progress month out", () => {
			const rows = months("2025-10", "2026-08", { cents: 30_000 });
			const trend = buildMonthlyTrend(
				[...rows, row("2026-09", 2_000)],
				thisMonth,
				longAgo,
				now,
			);
			expect(trend.average).toMatchObject({
				cents: 30_000,
				label: `Average ${formatWholeCurrency(30_000)}`,
				description: `Average of 11 complete months: ${formatCurrency(30_000)}`,
			});
		});

		it("counts the empty months inside a fold, and says how many", () => {
			const trend = buildMonthlyTrend(
				months("2025-10", "2026-09", {
					skip: ["2026-02", "2026-03"],
					cents: 30_000,
				}),
				thisMonth,
				longAgo,
				now,
			);
			// Nine months of €300 over eleven complete months.
			expect(trend.average?.cents).toBe(24_545);
			expect(trend.average?.description).toBe(
				`Average of 11 complete months (2 with no receipts): ${formatCurrency(24_545)}`,
			);
		});

		it("starts at the first receipt's month", () => {
			const trend = buildMonthlyTrend(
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
			expect(trend.band).toBeNull();
		});

		it("by quarter, leaves out a partial first quarter and the current one", () => {
			const first = new Date(2023, 8, 3);
			const trend = buildMonthlyTrend(
				months("2023-09", "2026-09", { cents: 10_000 }),
				{ from: first, to: now },
				first,
				now,
			);
			expect(trend.average).toMatchObject({
				cents: 30_000,
				label: `Average / quarter ${formatWholeCurrency(30_000)}`,
				description: `Average of 11 complete quarters: ${formatCurrency(30_000)}`,
			});
		});

		it("by quarter, keeps a first quarter the first receipt opened", () => {
			const first = new Date(2023, 6, 3);
			const trend = buildMonthlyTrend(
				months("2023-07", "2026-09", { cents: 10_000 }),
				{ from: first, to: now },
				first,
				now,
			);
			expect(trend.average?.description).toBe(
				`Average of 12 complete quarters: ${formatCurrency(30_000)}`,
			);
		});
	});

	describe("axis labels", () => {
		it("labels every month of a year, the year under the first and January", () => {
			const { slots } = buildMonthlyTrend(
				months("2025-10", "2026-09"),
				thisMonth,
				longAgo,
				now,
			);
			expect(wideLabels(slots).slice(0, 4)).toEqual([
				"Oct",
				"Nov",
				"Dec",
				"Jan",
			]);
			expect(narrowLabels(slots).slice(0, 4)).toEqual(["O", "N", "D", "J"]);
			expect(wideYears(slots)).toEqual([
				"2025",
				null,
				null,
				"2026",
				null,
				null,
				null,
				null,
				null,
				null,
				null,
				null,
			]);
		});

		it("leaves the year off an axis that sits inside one calendar year", () => {
			const newAccount = buildMonthlyTrend(
				months("2026-08", "2026-09"),
				thisMonth,
				new Date(2026, 7, 3),
				now,
			);
			expect(wideLabels(newAccount.slots)).toEqual(["Aug", "Sep"]);
			expect(narrowLabels(newAccount.slots)).toEqual(["A", "S"]);
			// No boundary to mark: the meta line carries the year instead.
			expect(wideYears(newAccount.slots)).toEqual([null, null]);
			expect(newAccount.metaText).toBe("August – September 2026");

			const oldRange = buildMonthlyTrend(
				months("2024-01", "2024-05"),
				period(2024, 3, 2024, 5),
				new Date(2024, 0, 20),
				now,
			);
			expect(wideYears(oldRange.slots)).toEqual([null, null, null, null, null]);
			expect(oldRange.metaText).toBe("January – May 2024");
		});

		it("drops the first column's year when January is right beside it", () => {
			const december = new Date(2026, 11, 5);
			const { slots } = buildMonthlyTrend(
				months("2025-12", "2026-11"),
				period(2026, 11, 2026, 11),
				longAgo,
				december,
			);
			expect(wideYears(slots).slice(0, 2)).toEqual([null, "2026"]);
		});

		it("thins past twelve columns: every other month from January, or quarterly below sm", () => {
			const { slots } = buildMonthlyTrend(
				months("2025-02", "2026-09"),
				{ from: new Date(2025, 1, 1), to: now },
				longAgo,
				now,
			);
			expect(wideLabels(slots).slice(0, 6)).toEqual([
				null,
				"Mar",
				null,
				"May",
				null,
				"Jul",
			]);
			expect(narrowLabels(slots).slice(0, 6)).toEqual([
				null,
				null,
				"Apr",
				null,
				null,
				"Jul",
			]);
			// The first labelled month carries the year, whichever it is.
			expect(slots[1].axis.wide?.year).toBe("2025");
			expect(slots[2].axis.narrow?.year).toBe("2025");
			expect(slots[11].axis.wide).toEqual({
				label: "Jan",
				compact: null,
				year: "2026",
			});
		});

		it("leaves a fold unlabelled on a thinned axis, and moves the year past it", () => {
			const { slots } = buildMonthlyTrend(
				months("2025-01", "2026-08", {
					skip: ["2025-11", "2025-12", "2026-01", "2026-02"],
				}),
				period(2025, 1, 2026, 8),
				longAgo,
				now,
			);
			expect(slots).toHaveLength(17);
			expect(slots[10]).toMatchObject({ kind: "gap" });
			expect(slots[10].axis).toEqual({ wide: null, narrow: null });
			expect(slots[11].axis.wide).toEqual({
				label: "Mar",
				compact: null,
				year: "2026",
			});
			expect(slots[12].axis.narrow).toEqual({
				label: "Apr",
				compact: null,
				year: "2026",
			});
		});

		it("labels quarters as Q1–Q4, the year under the first and each Q1", () => {
			const first = new Date(2023, 8, 3);
			const { slots } = buildMonthlyTrend(
				months("2023-09", "2026-09"),
				{ from: first, to: now },
				first,
				now,
			);
			expect(wideLabels(slots).slice(0, 3)).toEqual(["Q3", "Q4", "Q1"]);
			expect(wideYears(slots).slice(0, 7)).toEqual([
				"2023",
				null,
				"2024",
				null,
				null,
				null,
				"2025",
			]);
		});
	});
});
