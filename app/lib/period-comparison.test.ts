import { describe, expect, it } from "vitest";
import { formatCurrency } from "~/lib/format";
import {
	buildMonthlyColumns,
	buildPeriodComparison,
	type ComparisonPlan,
	MIN_PERCENT_BASE_CENTS,
	type MonthlySpendRow,
	resolveComparisonPlan,
} from "~/lib/period-comparison";

const now = new Date(2026, 8, 18); // 18 Sep 2026
const first = new Date(2025, 0, 12);
const thisMonth = { from: new Date(2026, 8, 1), to: now };
const lastMonth = { from: new Date(2026, 7, 1), to: new Date(2026, 7, 31) };

const ymd = (d: Date | undefined) =>
	d ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : null;

const plan = (id: string, span: { from: Date; to: Date }, at = now) =>
	resolveComparisonPlan(id, span, at, first);

describe("resolveComparisonPlan", () => {
	it("sets this month against the same dates last month", () => {
		const p = plan("current-month", thisMonth);
		expect(p.selected.inProgress).toBe(true);
		expect(p.mode).toBe("same-dates-last-month");
		expect(ymd(p.comparison?.from)).toEqual([2026, 8, 1]);
		expect(ymd(p.comparison?.to)).toEqual([2026, 8, 18]);
	});

	it("marks this month complete on its last day", () => {
		const day = new Date(2026, 8, 30);
		const p = plan("current-month", { from: thisMonth.from, to: day }, day);
		expect(p.selected.inProgress).toBe(false);
		expect(ymd(p.comparison?.to)).toEqual([2026, 8, 30]);
	});

	it("has no comparison where last month is too short for the same dates", () => {
		const day = new Date(2026, 2, 30);
		const p = plan(
			"current-month",
			{ from: new Date(2026, 2, 1), to: day },
			day,
		);
		expect(p.comparison).toBeNull();
	});

	it("crosses a year boundary", () => {
		const day = new Date(2026, 0, 9);
		const p = plan(
			"current-month",
			{ from: new Date(2026, 0, 1), to: day },
			day,
		);
		expect(ymd(p.comparison?.from)).toEqual([2025, 12, 1]);
		expect(ymd(p.comparison?.to)).toEqual([2025, 12, 9]);
	});

	it("sets last month against the whole month before it", () => {
		const p = plan("last-month", lastMonth);
		expect(p.selected.inProgress).toBe(false);
		expect(ymd(p.comparison?.from)).toEqual([2026, 7, 1]);
		expect(ymd(p.comparison?.to)).toEqual([2026, 7, 31]);
	});

	it("sets the last 30 days against the 30 before", () => {
		const p = plan("last-30-days", { from: new Date(2026, 7, 20), to: now });
		expect(p.selected.inProgress).toBe(false);
		expect(ymd(p.comparison?.from)).toEqual([2026, 7, 21]);
		expect(ymd(p.comparison?.to)).toEqual([2026, 8, 19]);
	});

	it("sets a custom range against the same number of days before it", () => {
		const p = plan("custom", {
			from: new Date(2026, 7, 12),
			to: new Date(2026, 7, 28),
		});
		expect(ymd(p.comparison?.from)).toEqual([2026, 7, 26]);
		expect(ymd(p.comparison?.to)).toEqual([2026, 8, 11]);
	});

	it("sets 3, 6 and 12 months against the same number of days, in progress", () => {
		const span = { from: new Date(2026, 6, 1), to: now }; // 80 days
		const p = plan("3months", span);
		expect(p.selected.inProgress).toBe(true);
		expect(p.months).toBe(3);
		expect(p.monthlyAverage).toBe(false);
		expect(ymd(p.comparison?.to)).toEqual([2026, 6, 30]);
		expect(ymd(p.comparison?.from)).toEqual([2026, 4, 12]);
	});

	it("sets year to date against the same dates last year", () => {
		const p = plan("year-to-date", { from: new Date(2026, 0, 1), to: now });
		expect(p.selected.inProgress).toBe(true);
		expect(ymd(p.comparison?.from)).toEqual([2025, 1, 1]);
		expect(ymd(p.comparison?.to)).toEqual([2025, 9, 18]);
	});

	it("has no year-to-date comparison for 29 February", () => {
		const day = new Date(2028, 1, 29);
		const p = plan(
			"year-to-date",
			{ from: new Date(2028, 0, 1), to: day },
			day,
		);
		expect(p.comparison).toBeNull();
	});

	it("has no automatic comparison for all time", () => {
		const p = plan("all-time", { from: first, to: now });
		expect(p.comparison).toBeNull();
		expect(p.monthlyAverage).toBe(false);
	});

	it("drops a comparison that ended before the first receipt", () => {
		const p = resolveComparisonPlan(
			"current-month",
			thisMonth,
			now,
			new Date(2026, 8, 3),
		);
		expect(p.comparison).toBeNull();
	});
});

const totals = (cents: number, receipts = 2) => ({
	totalSpentCents: cents,
	receiptCount: receipts,
});

function build(
	p: ComparisonPlan,
	selected: ReturnType<typeof totals>,
	comparison: ReturnType<typeof totals> | null,
	monthlyRows: MonthlySpendRow[] = [],
) {
	return buildPeriodComparison({
		plan: p,
		selectedTotals: selected,
		comparisonTotals: comparison,
		monthlyRows,
		firstReceiptDate: first,
		now,
	});
}

/** The same, where the case is known to have something to compare with. */
function compare(...args: Parameters<typeof build>) {
	const built = build(...args);
	if (built?.kind !== "comparison") throw new Error("nothing to compare");
	return built;
}

/** Why a period stands alone. */
function reasonOf(...args: Parameters<typeof build>) {
	const built = build(...args);
	if (built?.kind !== "alone") throw new Error("not alone");
	return built.reason;
}

const labels = (c: ReturnType<typeof compare>) => c.bars.map((b) => b.label);

describe("buildPeriodComparison", () => {
	const thisMonthPlan = plan("current-month", thisMonth);

	it("sets this month's dates over the same ones last month", () => {
		const c = compare(thisMonthPlan, totals(5_627, 3), totals(1_104, 1));
		expect(c).toMatchObject({
			sentence: `${formatCurrency(4_523)} above the same dates in August`,
			counts: "3 receipts so far, 1 by this date in August",
			detail: "1–18 Sept 2026 against 1–18 Aug 2026",
			namedBars: false,
		});
		expect(c.bars).toEqual([
			{
				id: "comparison",
				label: "1–18 Aug",
				datesText: "1–18 Aug 2026",
				valueText: formatCurrency(1_104),
				widthFraction: 1_104 / 5_627,
				receiptCount: 1,
			},
			{
				id: "selected",
				label: "1–18 Sept",
				datesText: "1–18 Sept 2026",
				valueText: formatCurrency(5_627),
				widthFraction: 1,
				receiptCount: 3,
			},
		]);
	});

	it("prints the dates on both bars where they cover the whole of last month", () => {
		const day = new Date(2026, 11, 30);
		const c = compare(
			plan("current-month", { from: new Date(2026, 11, 1), to: day }, day),
			totals(6_598, 3),
			totals(9_808, 4),
		);
		expect(labels(c)).toEqual(["1–30 Nov", "1–30 Dec"]);
		expect(c.detail).toBe("1–30 Dec 2026 against November 2026");
		expect(c.sentence).toBe(
			`${formatCurrency(3_210)}, 33% below the same dates in November`,
		);
		expect(c.bars[0].widthFraction).toBe(1);
	});

	describe("receipt counts", () => {
		const counts = (p: ComparisonPlan, selected = 1, comparison = 18) => {
			return compare(p, totals(1_500, selected), totals(30_000, comparison))
				.counts;
		};
		const at = (id: string, from: Date, to: Date) => plan(id, { from, to }, to);

		it("says so far and by this date for a month still running", () => {
			expect(counts(thisMonthPlan)).toBe(
				"1 receipt so far, 18 by this date in August",
			);
			expect(counts(thisMonthPlan, 2, 2)).toBe(
				"2 receipts so far, 2 by this date in August",
			);
			expect(counts(thisMonthPlan, 1_240, 987)).toBe(
				"1240 receipts so far, 987 by this date in August",
			);
		});

		it("drops so far on the month's last day", () => {
			expect(
				counts(
					at("current-month", new Date(2026, 8, 1), new Date(2026, 8, 30)),
				),
			).toBe("1 receipt, 18 on the same dates in August");
		});

		it("names both months for last month, across a year boundary too", () => {
			expect(counts(plan("last-month", lastMonth))).toBe(
				"1 receipt in August, 18 in July",
			);
			expect(
				counts(at("last-month", new Date(2026, 0, 1), new Date(2026, 0, 31))),
			).toBe("1 receipt in January, 18 in December");
		});

		it("names the previous days for last 30 days and a custom range", () => {
			expect(
				counts(plan("last-30-days", { from: new Date(2026, 7, 20), to: now })),
			).toBe("1 receipt, 18 in the previous 30 days");
			expect(
				counts(
					plan("custom", {
						from: new Date(2026, 7, 12),
						to: new Date(2026, 7, 28),
					}),
				),
			).toBe("1 receipt, 18 in the previous 17 days");
			expect(
				counts(plan("custom", { from: lastMonth.to, to: lastMonth.to })),
			).toBe("1 receipt, 18 the day before");
		});

		it("names the previous months for last 3 and 12 months", () => {
			expect(
				counts(plan("3months", { from: new Date(2026, 6, 1), to: now })),
			).toBe("1 receipt, 18 in the previous 3 months");
			expect(
				counts(plan("12months", { from: new Date(2025, 9, 1), to: now })),
			).toBe("1 receipt, 18 in the previous 12 months");
		});

		it("names last year for year to date, whole years on 31 December", () => {
			expect(
				counts(plan("year-to-date", { from: new Date(2026, 0, 1), to: now })),
			).toBe("1 receipt so far, 18 by this date last year");
			expect(
				counts(
					at("year-to-date", new Date(2026, 0, 1), new Date(2026, 11, 31)),
				),
			).toBe("1 receipt this year, 18 last year");
		});

		it("says them whatever the difference reads as", () => {
			const same = compare(thisMonthPlan, totals(9_850, 3), totals(9_800, 2));
			expect(same.counts).toBe("3 receipts so far, 2 by this date in August");
		});
	});

	it("withholds the percentage on a small base and a rounded-to-zero one", () => {
		expect(1_104).toBeLessThan(MIN_PERCENT_BASE_CENTS);
		expect(
			compare(thisMonthPlan, totals(5_627), totals(1_104)).sentence,
		).not.toMatch(/%/);
		const tiny = compare(thisMonthPlan, totals(50_030), totals(50_000));
		expect(tiny.sentence).not.toMatch(/%/);
	});

	it("prints a whole-number percentage on a sound base", () => {
		const c = compare(thisMonthPlan, totals(6_000), totals(4_000));
		expect(c.sentence).toBe(
			`${formatCurrency(2_000)}, 50% above the same dates in August`,
		);
	});

	it("reads below", () => {
		const c = compare(thisMonthPlan, totals(4_200), totals(9_800));
		expect(c.sentence).toContain("57% below");
	});

	it("reads about the same within 1%", () => {
		const c = compare(thisMonthPlan, totals(9_850), totals(9_800));
		expect(c.sentence).toBe("About the same as the same dates in August");
	});

	it("draws no negative bar for a period that came out as a refund", () => {
		const c = compare(thisMonthPlan, totals(-500, 1), totals(9_800));
		expect(c.bars.map((b) => b.widthFraction)).toEqual([1, 0]);
	});

	it("labels a last-month comparison by month", () => {
		const c = compare(
			plan("last-month", lastMonth),
			totals(666, 1),
			totals(1_075, 1),
		);
		expect(labels(c)).toEqual(["Jul", "Aug"]);
		expect(c.sentence).toBe(`${formatCurrency(409)} below July`);
	});

	it("names the previous days for a rolling window", () => {
		const c = compare(
			plan("last-30-days", { from: new Date(2026, 7, 20), to: now }),
			totals(23_870),
			totals(21_000),
		);
		expect(labels(c)).toEqual(["21 Jul – 19 Aug", "20 Aug – 18 Sept"]);
		expect(c.sentence).toContain("above the previous 30 days");
	});

	it("names a month only where both sides are whole ones", () => {
		// 30 days to 30 December: the 30 before are all of November.
		const day = new Date(2026, 11, 30);
		const c = compare(
			plan("last-30-days", { from: new Date(2026, 11, 1), to: day }, day),
			totals(6_598),
			totals(9_808),
		);
		expect(labels(c)).toEqual(["1–30 Nov", "1–30 Dec"]);
	});

	it("names the day before for a single day", () => {
		const day = new Date(2026, 7, 28);
		const c = compare(
			plan("custom", { from: day, to: day }),
			totals(3_000),
			totals(2_500),
		);
		expect(c.sentence).toContain("above the day before");
		expect(labels(c)).toEqual(["27 Aug", "28 Aug"]);
	});

	describe("year-long labels", () => {
		const named = (id: string, from: Date, to: Date) =>
			compare(plan(id, { from, to }, to), totals(93_779, 82), totals(329, 1));

		it("names the years for year to date, and keeps the dates in the detail", () => {
			const c = named("year-to-date", new Date(2026, 0, 1), now);
			expect(labels(c)).toEqual(["2025", "2026"]);
			expect(c.namedBars).toBe(true);
			expect(c.bars[0].datesText).toBe("1 Jan – 18 Sept 2025");
			expect(c.detail).toBe(
				"1 Jan – 18 Sept 2026 against 1 Jan – 18 Sept 2025",
			);
		});

		it("names the years for last 12 months in December", () => {
			const c = named("12months", new Date(2026, 0, 1), new Date(2026, 11, 25));
			expect(labels(c)).toEqual(["2025", "2026"]);
			expect(c.bars[0].datesText).toBe("7 Jan – 31 Dec 2025");
		});

		it("names the windows where last 12 months crosses a year end", () => {
			const c = named("12months", new Date(2025, 9, 1), now);
			expect(labels(c)).toEqual(["Previous 12 months", "Last 12 months"]);
			expect(c.bars.map((b) => b.datesText)).toEqual([
				"13 Oct 2024 – 30 Sept 2025",
				"1 Oct 2025 – 18 Sept 2026",
			]);
		});

		it("names the windows on 31 December of a leap year, 366 days long", () => {
			const c = named("12months", new Date(2028, 0, 1), new Date(2028, 11, 31));
			expect(labels(c)).toEqual(["Previous 12 months", "Last 12 months"]);
		});

		it("keeps the dates for a short period either side of New Year", () => {
			const c = named("3months", new Date(2026, 0, 1), new Date(2026, 2, 20));
			expect(labels(c)).toEqual(["14 Oct – 31 Dec", "1 Jan – 20 Mar"]);
			expect(c.namedBars).toBe(false);
		});
	});

	it("quotes a monthly average only over three completed months", () => {
		const rows = (from: number, to: number) =>
			Array.from({ length: to - from + 1 }, (_, i) => ({
				monthKey: `2026-${String(from + i).padStart(2, "0")}`,
				totalCents: 30_000,
				receiptCount: 3,
			}));
		const sixMonths = plan("6months", { from: new Date(2026, 3, 1), to: now });
		expect(
			buildMonthlyColumns({
				plan: sixMonths,
				selectedTotals: totals(151_800),
				monthlyRows: rows(4, 9),
				firstReceiptDate: first,
				now,
			})?.note,
		).toContain(`Average ${formatCurrency(30_000)} a month, Apr – Aug`);
		// Last 3 months holds the current month, so it can never quote one.
		const threeMonths = plan("3months", {
			from: new Date(2026, 6, 1),
			to: now,
		});
		expect(threeMonths.monthlyAverage).toBe(false);
		expect(
			build(threeMonths, totals(64_100), totals(59_400), rows(7, 9))?.note,
		).toBeNull();
	});

	it("explains a missing equivalent span rather than asking for more receipts", () => {
		const day = new Date(2026, 9, 31);
		const p = plan(
			"current-month",
			{ from: new Date(2026, 9, 1), to: day },
			day,
		);
		expect(reasonOf(p, totals(5_627, 3), null)).toBe(
			"Nothing to compare with: last month was shorter",
		);
		const leapDay = new Date(2028, 1, 29);
		expect(
			reasonOf(
				plan(
					"year-to-date",
					{ from: new Date(2028, 0, 1), to: leapDay },
					leapDay,
				),
				totals(5_627, 3),
				null,
			),
		).toBe("Nothing to compare with: last year had no 29 February");
	});

	it("leaves out a first month that was only part-recorded", () => {
		const sixMonths = plan("6months", { from: new Date(2026, 3, 1), to: now });
		const rows = [5, 6, 7, 8].map((m) => ({
			monthKey: `2026-0${m}`,
			totalCents: 30_000,
			receiptCount: 3,
		}));
		const note = (firstReceipt: Date) =>
			buildMonthlyColumns({
				plan: sixMonths,
				selectedTotals: totals(20_000),
				monthlyRows: rows,
				firstReceiptDate: firstReceipt,
				now,
			})?.note;
		// First receipt on 1 May: May–Aug, four full months.
		expect(note(new Date(2026, 4, 1))).toContain("a month, May – Aug");
		// First receipt on 12 May: May was only part-recorded, so Jun–Aug.
		expect(note(new Date(2026, 4, 12))).toContain("a month, Jun – Aug");
	});

	it("says nothing about an average before three months have closed", () => {
		const sixMonths = plan("6months", { from: new Date(2026, 3, 1), to: now });
		const c = buildMonthlyColumns({
			plan: sixMonths,
			selectedTotals: totals(20_000),
			monthlyRows: [],
			firstReceiptDate: new Date(2026, 7, 5), // one closed month on record
			now,
		});
		expect(c?.note).toBe("September is in progress");
	});

	it("gives no note where the preset quotes no average", () => {
		expect(build(thisMonthPlan, totals(5_627), totals(1_104))?.note).toBeNull();
	});

	it("says how far back all time goes", () => {
		expect(
			build(
				plan("all-time", { from: first, to: now }),
				totals(490_040, 128),
				null,
			),
		).toEqual({
			kind: "alone",
			reason: "Every receipt since 12 Jan 2025",
			reasonGivesDates: true,
			note: null,
		});
	});

	it("says which period has nothing in it to compare with", () => {
		for (const empty of [totals(0, 0), totals(-300, 1)]) {
			expect(reasonOf(thisMonthPlan, totals(5_627, 3), empty)).toBe(
				"No spending from the same dates in August to compare with",
			);
		}
	});

	it("says so where the comparison ended before the first receipt", () => {
		const p = resolveComparisonPlan(
			"current-month",
			thisMonth,
			now,
			new Date(2026, 8, 3),
		);
		expect(reasonOf(p, totals(5_627, 3), null)).toBe(
			"No earlier spending to compare with yet",
		);
	});

	it("has nothing to say for a period with no receipts", () => {
		expect(build(thisMonthPlan, totals(0, 0), totals(1_104, 1))).toBeNull();
	});
});

describe("buildMonthlyColumns", () => {
	const sixMonths = plan("6months", { from: new Date(2026, 3, 1), to: now });
	const row = (month: number, totalCents: number, receiptCount = 3) => ({
		monthKey: `2026-${String(month).padStart(2, "0")}`,
		totalCents,
		receiptCount,
	});
	const columns = (
		rows: MonthlySpendRow[],
		p: ComparisonPlan = sixMonths,
		at = now,
	) =>
		buildMonthlyColumns({
			plan: p,
			selectedTotals: totals(
				rows.reduce((sum, r) => sum + r.totalCents, 0),
				rows.reduce((sum, r) => sum + r.receiptCount, 0),
			),
			monthlyRows: rows,
			firstReceiptDate: first,
			now: at,
		});

	it("draws Last 6 months by month, with no comparison to query", () => {
		expect(sixMonths).toMatchObject({
			mode: "by-month",
			comparison: null,
			monthlyAverage: true,
		});
		expect(sixMonths.selected.inProgress).toBe(true);
	});

	it("gives every month in the window a column, oldest first, an empty one at zero", () => {
		const c = columns([
			row(4, 28_450),
			row(5, 31_210),
			row(7, 33_740),
			row(9, 14_380, 2),
		]);
		expect(c?.kind).toBe("months");
		expect(c?.columns.map((col) => col.label)).toEqual([
			"Apr",
			"May",
			"Jun",
			"Jul",
			"Aug",
			"Sept",
		]);
		expect(c?.columns[2]).toMatchObject({
			monthKey: "2026-06",
			title: "June 2026",
			heightFraction: 0,
			receiptCount: 0,
			inProgress: false,
		});
		// €337.40 is the tallest, under a €400 ceiling.
		expect(c?.ticks.map((t) => t.label)).toEqual([
			"€0",
			"€150",
			"€300",
			"€450",
		]);
		expect(c?.columns[3]).toMatchObject({
			valueText: formatCurrency(33_740),
			shortValueText: "€337",
			heightFraction: 33_740 / 45_000,
		});
	});

	it("marks only the current month as to date", () => {
		const c = columns([row(8, 29_960), row(9, 14_380)]);
		expect(c?.columns.map((col) => col.inProgress)).toEqual([
			false,
			false,
			false,
			false,
			false,
			true,
		]);
		expect(c?.note).toMatch(/^September is in progress/);
	});

	it("says the average after the month in progress", () => {
		const c = columns([4, 5, 6, 7, 8, 9].map((m) => row(m, 30_000)));
		expect(c?.note).toBe(
			`September is in progress. Average ${formatCurrency(30_000)} a month, Apr – Aug.`,
		);
	});

	it("has nothing running on the month's last day", () => {
		const day = new Date(2026, 8, 30, 12);
		const p = plan("6months", { from: new Date(2026, 3, 1), to: day }, day);
		const c = columns(
			[4, 5, 6, 7, 8, 9].map((m) => row(m, 30_000)),
			p,
			day,
		);
		expect(c?.columns.some((col) => col.inProgress)).toBe(false);
		// September only counts towards the average once it has closed.
		expect(c?.note).toBe(
			`Average ${formatCurrency(30_000)} a month, Apr – Aug`,
		);
	});

	it("says nothing with neither a running month nor an average", () => {
		const day = new Date(2026, 8, 30, 12);
		const p = plan("6months", { from: new Date(2026, 3, 1), to: day }, day);
		const c = buildMonthlyColumns({
			plan: p,
			selectedTotals: totals(14_380),
			monthlyRows: [row(9, 14_380)],
			firstReceiptDate: new Date(2026, 8, 2),
			now: day,
		});
		expect(c?.note).toBeNull();
	});

	it("has nothing to say for a period with no receipts", () => {
		expect(columns([])).toBeNull();
	});

	it("is the only builder a by-month plan reaches", () => {
		expect(() => build(sixMonths, totals(20_000), null)).toThrow(
			/buildMonthlyColumns/,
		);
	});
});
