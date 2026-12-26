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
		topSpend: { label: "Produce", cents: 4_700 },
		firstReceiptDate: first,
		now,
	});
}

describe("buildPeriodComparison", () => {
	const thisMonthPlan = plan("current-month", thisMonth);

	it("labels this month's bars with exact dates and says it is in progress", () => {
		const c = build(thisMonthPlan, totals(5_627, 3), totals(1_104, 1));
		expect(c?.bars.map((b) => b.label)).toEqual(["1–18 Aug", "Sept to date"]);
		expect(c?.bars.map((b) => b.wideLabel)).toEqual(["1–18 Aug", "1–18 Sept"]);
		expect(c?.bars[1]).toMatchObject({
			datesText: "1–18 Sept 2026",
			inProgress: true,
			heightFraction: 5_627 / 6_000,
		});
		expect(c?.strip).toMatchObject({
			kind: "above",
			sentence: `September is in progress · ${formatCurrency(4_523)} above the same dates last month.`,
			detail: "Compared with 1–18 Aug 2026",
			compactSentence: "September is in progress.",
		});
		expect(c?.headline).toEqual({
			kind: "above",
			sentence: `${formatCurrency(4_523)} above the same dates in August`,
			counts: "3 receipts so far, 1 by this date in August",
			detail: "Compared with 1–18 Aug 2026",
		});
	});

	describe("receipt counts", () => {
		const counts = (p: ComparisonPlan, selected = 1, comparison = 18) => {
			const c = build(p, totals(1_500, selected), totals(30_000, comparison));
			// Both sizes say the same thing: the header's box, the panel's strip.
			expect(c?.strip.counts).toBe(c?.headline?.counts);
			return c?.headline?.counts;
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
			const same = build(thisMonthPlan, totals(9_850, 3), totals(9_800, 2));
			expect(same?.headline).toMatchObject({
				kind: "same",
				counts: "3 receipts so far, 2 by this date in August",
			});
		});

		it("says none with nothing to compare", () => {
			for (const none of [null, totals(0, 0)]) {
				const c = build(thisMonthPlan, totals(1_500, 1), none);
				expect(c?.headline).toBeNull();
				expect(c?.strip.counts).toBeNull();
			}
		});
	});

	it("scales the columns against a ceiling above the taller one", () => {
		const c = build(thisMonthPlan, totals(5_627, 3), totals(1_104, 1));
		expect(c?.ticks.map((t) => t.label)).toEqual(["€0", "€20", "€40", "€60"]);
		expect(c?.ticks.at(-1)?.fraction).toBe(1);
		expect(c?.bars[0].heightFraction).toBeCloseTo(1_104 / 6_000);
	});

	it("withholds the percentage on a small base and a rounded-to-zero one", () => {
		expect(1_104).toBeLessThan(MIN_PERCENT_BASE_CENTS);
		expect(
			build(thisMonthPlan, totals(5_627), totals(1_104))?.strip.sentence,
		).not.toMatch(/%/);
		const tiny = build(thisMonthPlan, totals(50_030), totals(50_000));
		expect(tiny?.strip.sentence).not.toMatch(/%/);
	});

	it("prints a whole-number percentage on a sound base", () => {
		const c = build(thisMonthPlan, totals(6_000), totals(4_000));
		expect(c?.headline?.sentence).toBe(
			`${formatCurrency(2_000)}, 50% above the same dates in August`,
		);
	});

	it("reads below", () => {
		const c = build(thisMonthPlan, totals(4_200), totals(9_800));
		expect(c?.strip.kind).toBe("below");
		expect(c?.headline?.sentence).toContain("57% below");
	});

	it("reads about the same within 1%", () => {
		const c = build(thisMonthPlan, totals(9_850), totals(9_800));
		expect(c?.strip.kind).toBe("same");
		expect(c?.headline?.sentence).toBe(
			"About the same as the same dates in August",
		);
	});

	it("labels a last-month comparison by month, both complete", () => {
		const c = build(
			plan("last-month", lastMonth),
			totals(666, 1),
			totals(1_075, 1),
		);
		expect(c?.bars.map((b) => b.label)).toEqual(["Jul", "Aug"]);
		expect(c?.bars.every((b) => !b.inProgress)).toBe(true);
		expect(c?.strip.sentence).toBe(`${formatCurrency(409)} below July.`);
		expect(c?.strip.compactSentence).toBeNull();
	});

	it("names the previous days for a rolling window", () => {
		const c = build(
			plan("last-30-days", { from: new Date(2026, 7, 20), to: now }),
			totals(23_870),
			totals(21_000),
		);
		expect(c?.bars.map((b) => b.label)).toEqual([
			"21 Jul – 19 Aug",
			"20 Aug – 18 Sept",
		]);
		expect(c?.strip.sentence).toContain("above the previous 30 days.");
	});

	it("marks year to date in progress and names the year before", () => {
		const c = build(
			plan("year-to-date", { from: new Date(2026, 0, 1), to: now }),
			totals(284_000),
			totals(260_500),
		);
		expect(c?.strip.sentence).toMatch(/^This year is in progress · /);
		expect(c?.strip.detail).toBe("Compared with 1 Jan – 18 Sept 2025");
	});

	describe("year-long labels", () => {
		const bars = (id: string, from: Date, to: Date) => {
			const c = buildPeriodComparison({
				plan: plan(id, { from, to }, to),
				selectedTotals: totals(93_779, 82),
				comparisonTotals: totals(329, 1),
				monthlyRows: [],
				topSpend: null,
				firstReceiptDate: first,
				now: to,
			});
			// Both sizes print the same label.
			expect(c?.bars.map((b) => b.wideLabel)).toEqual(
				c?.bars.map((b) => b.label),
			);
			return c;
		};

		it("names the years for year to date, and keeps the dates in the strip", () => {
			const c = bars("year-to-date", new Date(2026, 0, 1), now);
			expect(c?.bars.map((b) => b.label)).toEqual(["2025", "2026"]);
			expect(c?.bars[0].datesText).toBe("1 Jan – 18 Sept 2025");
			expect(c?.strip.detail).toBe("Compared with 1 Jan – 18 Sept 2025");
		});

		it("names the years for last 12 months in December", () => {
			const c = bars("12months", new Date(2026, 0, 1), new Date(2026, 11, 25));
			expect(c?.bars.map((b) => b.label)).toEqual(["2025", "2026"]);
			expect(c?.headline?.detail).toBe("Compared with 7 Jan – 31 Dec 2025");
		});

		it("names the windows where last 12 months crosses a year end", () => {
			const c = bars("12months", new Date(2025, 9, 1), now);
			expect(c?.bars.map((b) => b.label)).toEqual([
				"Previous 12 months",
				"Last 12 months",
			]);
			expect(c?.bars[1].datesText).toBe("1 Oct 2025 – 18 Sept 2026");
			expect(c?.headline?.detail).toBe(
				"Compared with 13 Oct 2024 – 30 Sept 2025",
			);
		});

		it("names the windows on 31 December of a leap year, 366 days long", () => {
			const c = bars("12months", new Date(2028, 0, 1), new Date(2028, 11, 31));
			expect(c?.bars.map((b) => b.label)).toEqual([
				"Previous 12 months",
				"Last 12 months",
			]);
		});

		it("keeps the dates with nothing to compare", () => {
			const c = build(
				plan("12months", { from: new Date(2025, 9, 1), to: now }),
				totals(93_779, 82),
				totals(0, 0),
			);
			expect(c?.bars.map((b) => b.label)).toEqual([
				"1 Oct 2025 – 18 Sept 2026",
			]);
		});

		it("keeps the dates for a short period either side of New Year", () => {
			const c = bars("3months", new Date(2026, 0, 1), new Date(2026, 2, 20));
			expect(c?.bars.map((b) => b.label)).toEqual([
				"14 Oct – 31 Dec",
				"1 Jan – 20 Mar",
			]);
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
			})?.strip?.note,
		).toBe(`Average ${formatCurrency(30_000)}/month across Apr – Aug.`);
		// Last 3 months holds the current month, so it can never quote one.
		const threeMonths = plan("3months", {
			from: new Date(2026, 6, 1),
			to: now,
		});
		expect(threeMonths.monthlyAverage).toBe(false);
		expect(
			build(threeMonths, totals(64_100), totals(59_400), rows(7, 9))?.strip
				.note,
		).toBeNull();
	});

	it("explains a missing equivalent span rather than asking for more receipts", () => {
		const day = new Date(2026, 9, 31);
		const p = plan(
			"current-month",
			{ from: new Date(2026, 9, 1), to: day },
			day,
		);
		const c = build(p, totals(5_627, 3), null);
		expect(c?.strip.compactSentence).toBe(
			"No equivalent dates to compare with.",
		);
		expect(c?.strip.detail).toBe("Last month is shorter than this one.");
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
			})?.strip?.note;
		// First receipt on 1 May: May–Aug, four full months.
		expect(note(new Date(2026, 4, 1))).toContain("across May – Aug");
		// First receipt on 12 May: May was only part-recorded, so Jun–Aug.
		expect(note(new Date(2026, 4, 12))).toContain("across Jun – Aug");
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
		expect(c?.strip).toMatchObject({
			sentence: "September is in progress.",
			note: null,
		});
	});

	it("gives no note where the preset quotes no average", () => {
		expect(
			build(thisMonthPlan, totals(5_627), totals(1_104))?.strip.note,
		).toBeNull();
	});

	it("draws all time alone, with lifetime context and no delta", () => {
		const c = build(
			plan("all-time", { from: first, to: now }),
			totals(490_040, 128),
			null,
		);
		expect(c?.bars).toHaveLength(1);
		expect(c?.headline).toBeNull();
		expect(c?.strip).toMatchObject({
			kind: "info",
			sentence: `${formatCurrency(490_040)} across 128 receipts.`,
			detail: `From 12 Jan 2025 to today · Most spent: Produce · ${formatCurrency(4_700)}`,
		});
	});

	it("says there is no comparable period when the comparison holds no receipts", () => {
		for (const empty of [totals(0, 0), totals(-300, 1)]) {
			const c = build(thisMonthPlan, totals(5_627, 3), empty);
			expect(c?.bars).toHaveLength(1);
			expect(c?.headline).toBeNull();
			expect(c?.strip.detail).toBe(
				"Add more receipts to compare spending over time.",
			);
			expect(c?.strip.compactSentence).toBe("No comparable period yet.");
		}
	});

	it("has no panel content for a period with no receipts", () => {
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
		expect(c?.strip?.sentence).toBe("September is in progress.");
	});

	it("puts the average under the month in progress, and both on a phone", () => {
		const c = columns([4, 5, 6, 7, 8, 9].map((m) => row(m, 30_000)));
		const average = `Average ${formatCurrency(30_000)}/month across Apr – Aug.`;
		expect(c?.strip).toMatchObject({
			kind: "info",
			sentence: "September is in progress.",
			detail: null,
			note: average,
			compactSentence: `September is in progress. ${average}`,
		});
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
		expect(c?.strip?.sentence).toBe(
			`Average ${formatCurrency(30_000)}/month across Apr – Aug.`,
		);
		expect(c?.strip?.note).toBeNull();
	});

	it("leaves the strip out with neither a running month nor an average", () => {
		const day = new Date(2026, 8, 30, 12);
		const p = plan("6months", { from: new Date(2026, 3, 1), to: day }, day);
		const c = buildMonthlyColumns({
			plan: p,
			selectedTotals: totals(14_380),
			monthlyRows: [row(9, 14_380)],
			firstReceiptDate: new Date(2026, 8, 2),
			now: day,
		});
		expect(c?.strip).toBeNull();
	});

	it("has no panel content for a period with no receipts", () => {
		expect(columns([])).toBeNull();
	});

	it("is the only builder a by-month plan reaches", () => {
		expect(() => build(sixMonths, totals(20_000), null)).toThrow(
			/buildMonthlyColumns/,
		);
	});
});
