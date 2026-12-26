import { endOfDay, monthKeysInRange, startOfDay } from "~/lib/date-range";
import {
	describeCount,
	formatCurrency,
	formatWholeCurrency,
} from "~/lib/format";

export interface MonthlySpendRow {
	/** `YYYY-MM`, local time — see `monthKeyOf` in `~/lib/date-range`. */
	monthKey: string;
	totalCents: number;
	receiptCount: number;
}

/** Round steps a gridline may sit on, per power of ten. */
const STEP_MULTIPLIERS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** Gridlines above the baseline the axis aims for — it lands on 2 or 3. */
const TARGET_INTERVALS = 3;

/**
 * Evenly spaced gridline values in cents, from zero up to the first round step
 * above `maxCents` — `39 800` → `[0, 15 000, 30 000, 45 000]`. The top tick is
 * the chart's ceiling, so the tallest column never touches the frame and every
 * gridline is a whole number of euros (at least €10 apart).
 */
export function axisTicks(maxCents: number): number[] {
	const raw = Math.max(maxCents, 1) / TARGET_INTERVALS;
	const magnitude = Math.max(1_000, 10 ** Math.floor(Math.log10(raw)));
	const step =
		STEP_MULTIPLIERS.map((m) => Math.round(m * magnitude)).find(
			(s) => s >= raw,
		) ?? 10 * magnitude;
	// `floor + 1`, not `ceil`: a maximum sitting exactly on a step gets one more
	// gridline above it rather than touching the top.
	const intervals = Math.floor(Math.max(maxCents, 0) / step) + 1;
	return Array.from({ length: intervals + 1 }, (_, i) => i * step);
}

export interface ComparisonTick {
	label: string;
	/** 0–1 of the chart's ceiling (the top tick). */
	fraction: number;
}

/** The scale down a chart's left, and the ceiling its columns are a fraction of. */
function chartScale(maxCents: number): {
	ticks: ComparisonTick[];
	ceiling: number;
} {
	const values = axisTicks(maxCents);
	const ceiling = values[values.length - 1];
	return {
		ticks: values.map((cents) => ({
			label: formatWholeCurrency(cents),
			fraction: cents / ceiling,
		})),
		ceiling,
	};
}

interface Span {
	from: Date;
	to: Date;
}

/** How the comparison span was matched to the selected one. */
export type ComparisonMode =
	| "same-dates-last-month"
	| "previous-month"
	| "previous-days"
	| "previous-months"
	| "same-dates-last-year"
	| "by-month"
	| "none";

export interface ComparisonPlan {
	rangeId: string;
	selected: Span & {
		/** Includes today but hasn't reached its natural end — "to date". */
		inProgress: boolean;
	};
	/**
	 * The span to set it against, or `null` with nothing to compare with: All
	 * time, Last 6 months (drawn month by month instead), or a period whose same
	 * dates last month or year don't exist (30 Mar against February) — an uneven
	 * pair is worse than none.
	 */
	comparison: Span | null;
	mode: ComparisonMode;
	/** Whole months the preset names — the "previous 3 months" wording. */
	months: number | null;
	/** Whether to quote a monthly average, once enough months have closed. */
	monthlyAverage: boolean;
}

/**
 * A prior spend under this doesn't earn a percentage: "+410%" over €11 reads
 * as a bigger event than it is. The euro difference is always shown.
 */
export const MIN_PERCENT_BASE_CENTS = 2_000;

/** A difference within 1% of the comparison reads as "about the same". */
const SAME_TOLERANCE = 0.01;

/** The fewest completed months a monthly average is quoted over. */
export const MIN_AVERAGE_MONTHS = 3;

// A fixed table rather than `toLocaleDateString`, so the names never depend on
// the runtime's ICU version.
const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const monthLong = (d: Date) => MONTH_NAMES[d.getMonth()];
// "Sept": en-GB's own abbreviation, the one `Intl` (and so every other date on
// the dashboard) prints — not a three-letter cut.
const monthShort = (d: Date) =>
	d.getMonth() === 8 ? "Sept" : monthLong(d).slice(0, 3);
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();

const DAY_MS = 86_400_000;
const daysIn = (from: Date, to: Date) =>
	Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS) +
	1;
const isLastDayOfMonth = (d: Date) =>
	d.getDate() === new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
const isMonthStart = (d: Date) => d.getDate() === 1;

/** The span of the same length that ends the day before `span` starts. */
function previousPeriod(span: Span): Span {
	const days = daysIn(span.from, span.to);
	const end = endOfDay(
		new Date(
			span.from.getFullYear(),
			span.from.getMonth(),
			span.from.getDate() - 1,
		),
	);
	const start = startOfDay(
		new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1)),
	);
	return { from: start, to: end };
}

/**
 * What the selected period is compared with — see the comparison principle:
 * equivalent spans only, never a part-month against a whole one, never a
 * rolling window against a calendar one.
 *
 * - **This month**: the same dates last month (1-17 Sept vs 1-17 Aug).
 * - **Last month**: the whole month before it.
 * - **Last 30 days**, **custom**: the run of days of the same length just before.
 * - **Last 3 / 12 months**: the same, by day count — the window includes the
 *   current, part-run month, so a calendar-month pair would be uneven.
 * - **Last 6 months**: none — one column per calendar month instead
 *   (`buildMonthlyColumns`), the current one marked "to date".
 * - **Year to date**: the same dates last year.
 * - **All time**: none.
 */
export function resolveComparisonPlan(
	rangeId: string,
	selected: Span,
	now: Date,
	firstReceiptDate: Date | null = null,
): ComparisonPlan {
	const plan = planFor(rangeId, selected, now);
	// A span that ended before the first receipt can hold nothing — no query.
	return plan.comparison &&
		firstReceiptDate &&
		plan.comparison.to < startOfDay(firstReceiptDate)
		? { ...plan, comparison: null }
		: plan;
}

function planFor(rangeId: string, selected: Span, now: Date): ComparisonPlan {
	const year = selected.from.getFullYear();
	const month = selected.from.getMonth();
	const base = { rangeId, months: null, monthlyAverage: false };

	switch (rangeId) {
		case "current-month": {
			const day = now.getDate();
			const fits = day <= new Date(year, month, 0).getDate();
			return {
				...base,
				selected: { ...selected, inProgress: !isLastDayOfMonth(now) },
				comparison: fits
					? {
							from: startOfDay(new Date(year, month - 1, 1)),
							to: endOfDay(new Date(year, month - 1, day)),
						}
					: null,
				mode: fits ? "same-dates-last-month" : "none",
			};
		}
		case "last-month":
			return {
				...base,
				selected: { ...selected, inProgress: false },
				comparison: {
					from: startOfDay(new Date(year, month - 1, 1)),
					to: endOfDay(new Date(year, month, 0)),
				},
				mode: "previous-month",
			};
		case "6months":
			return {
				...base,
				// Five months have closed by the time the current one starts, so
				// the columns can carry an average once the receipts span three.
				monthlyAverage: true,
				selected: { ...selected, inProgress: !isLastDayOfMonth(now) },
				comparison: null,
				mode: "by-month",
			};
		case "3months":
		case "12months": {
			const months = Number.parseInt(rangeId, 10);
			return {
				...base,
				months,
				// Three months always holds the current, unfinished one — two
				// completed months at most, so there is never an average to quote.
				monthlyAverage: months > 3,
				selected: { ...selected, inProgress: !isLastDayOfMonth(now) },
				comparison: previousPeriod(selected),
				mode: "previous-months",
			};
		}
		case "year-to-date": {
			const day = selected.to.getDate();
			const toMonth = selected.to.getMonth();
			const fits = day <= new Date(year - 1, toMonth + 1, 0).getDate();
			return {
				...base,
				monthlyAverage: true,
				selected: {
					...selected,
					inProgress: !(now.getMonth() === 11 && now.getDate() === 31),
				},
				comparison: fits
					? {
							from: startOfDay(new Date(year - 1, 0, 1)),
							to: endOfDay(new Date(year - 1, toMonth, day)),
						}
					: null,
				mode: fits ? "same-dates-last-year" : "none",
			};
		}
		case "all-time":
			return {
				...base,
				selected: { ...selected, inProgress: false },
				comparison: null,
				mode: "none",
			};
		default:
			// Last 30 days, and a custom range — a window is like-for-like with the
			// window before it however it ends.
			return {
				...base,
				selected: { ...selected, inProgress: false },
				comparison: previousPeriod(selected),
				mode: "previous-days",
			};
	}
}

export interface ComparisonBar {
	id: "comparison" | "selected";
	/** Under the bar on a phone — "1–18 Aug", "Sept to date", "2025". */
	label: string;
	/** Under the bar from `@md` — "1–18 Sept"; a year-long pair keeps its name. */
	wideLabel: string;
	/** The exact dates, for a screen reader — "1–17 Sept 2026". */
	datesText: string;
	/** Exact figure, with cents — printed above the bar; two columns leave room for it. */
	valueText: string;
	/** 0–1 of the chart's ceiling — the top tick. */
	heightFraction: number;
	inProgress: boolean;
	receiptCount: number;
}

export type StripKind = "above" | "below" | "same" | "info";

export interface ComparisonStrip {
	kind: StripKind;
	/** The line: what state the period is in, then the difference and what it is measured against. */
	sentence: string;
	/** How many receipts each side rests on; `null` with nothing to compare. */
	counts: string | null;
	/** The comparison's exact dates, or why there is no comparison. */
	detail: string | null;
	/** The monthly average, once three months have closed; `null` before. */
	note: string | null;
	/**
	 * What the strip says on a phone, where the header carries the difference:
	 * "September is in progress." — or `null` to leave the strip out.
	 */
	compactSentence: string | null;
}

/** The header's box on a phone, under the total. */
export interface ComparisonHeadline {
	kind: Exclude<StripKind, "info">;
	sentence: string;
	/** "1 receipt so far, 18 by this date in August". */
	counts: string;
	detail: string;
}

export interface PeriodComparison {
	kind: "comparison";
	/** One column with nothing to set it against, else the comparison then the selected period. */
	bars: ComparisonBar[];
	/** The scale down the left, zero first. */
	ticks: ComparisonTick[];
	strip: ComparisonStrip;
	headline: ComparisonHeadline | null;
	/** Under the panel's title — how the two spans were matched; `null` with nothing to match. */
	subtitle: string | null;
	/** Names the chart for assistive tech. */
	chartLabel: string;
}

interface Totals {
	totalSpentCents: number;
	receiptCount: number;
}

/**
 * The dashboard's own range punctuation — `formatDateRangeCompact`'s: a bare
 * en dash inside a month ("1–18 Aug"), a spaced one between two ("1 Jul – 18 Sept").
 */
const between = (from: string, to: string) => `${from} – ${to}`;

/** "1–18 Aug", "1 Jul – 18 Sept", "18 Sept 2025 – 17 Sept 2026"; whole months as "Jun – Aug". */
function barSpan(span: Span): string {
	const { from, to } = span;
	const sameYear = from.getFullYear() === to.getFullYear();
	if (isMonthStart(from) && isLastDayOfMonth(to)) {
		if (monthIndex(from) === monthIndex(to)) return monthShort(from);
		return sameYear
			? between(monthShort(from), monthShort(to))
			: between(
					`${monthShort(from)} ${from.getFullYear()}`,
					`${monthShort(to)} ${to.getFullYear()}`,
				);
	}
	return dayRange(span, !sameYear);
}

/**
 * The names a year-long pair goes by, the comparison's first, or `null` to
 * label the bars by their dates. Two spans a year apart otherwise print
 * near-identical dates ("7 Jan – 31 Dec", "1 Jan – 25 Dec") or long ones
 * ("3 Mar 2025 – 31 Jan 2026"); the strip and the header still give them.
 *
 * "2025" and "2026" where each side sits in one calendar year: Year to date,
 * and Last 12 months in December. Any other month Last 12 months crosses a
 * year end, so its bars say "Previous 12 months" and "Last 12 months".
 *
 * Shorter presets keep their dates: This month in January also straddles two
 * years, but its December isn't "2025".
 */
function yearLongLabels(
	{ rangeId, selected }: ComparisonPlan,
	comparison: Span,
): [comparison: string, selected: string] | null {
	if (rangeId !== "year-to-date" && rangeId !== "12months") return null;
	const inOneYear = ({ from, to }: Span) =>
		from.getFullYear() === to.getFullYear();
	if (inOneYear(comparison) && inOneYear(selected)) {
		return [
			`${comparison.from.getFullYear()}`,
			`${selected.from.getFullYear()}`,
		];
	}
	return ["Previous 12 months", "Last 12 months"];
}

/** The days, in the dashboard's day-first order, with years when `years` says so. */
function dayRange({ from, to }: Span, years: boolean): string {
	const day = (d: Date) => `${d.getDate()} ${monthShort(d)}`;
	const withYear = (d: Date) => `${day(d)} ${d.getFullYear()}`;
	if (monthIndex(from) === monthIndex(to)) {
		const days =
			from.getDate() === to.getDate()
				? day(to)
				: `${from.getDate()}–${day(to)}`;
		return years ? `${days} ${to.getFullYear()}` : days;
	}
	return years
		? between(withYear(from), withYear(to))
		: between(day(from), day(to));
}

/** "1–18 Aug 2026", "12 Apr – 30 Jun 2026", "18 Sept 2025 – 17 Sept 2026"; a whole month by name. */
function datesText(span: Span): string {
	const { from, to } = span;
	if (
		isMonthStart(from) &&
		isLastDayOfMonth(to) &&
		monthIndex(from) === monthIndex(to)
	) {
		return `${monthLong(from)} ${from.getFullYear()}`;
	}
	if (from.getFullYear() !== to.getFullYear()) return dayRange(span, true);
	const text = dayRange(span, false);
	return `${text} ${to.getFullYear()}`;
}

/** "Average €42/month across Jun – Aug" over the months that have closed, or `null` until three have. */
function monthlyAverageNote(
	span: Span,
	rows: MonthlySpendRow[],
	firstReceiptDate: Date,
	now: Date,
): string | null {
	const first = Math.max(
		monthIndex(span.from) + (isMonthStart(span.from) ? 0 : 1),
		// A first receipt part-way through a month leaves that month part-recorded.
		monthIndex(firstReceiptDate) + (firstReceiptDate.getDate() === 1 ? 0 : 1),
	);
	const last = Math.min(monthIndex(span.to), monthIndex(now) - 1);
	const count = last - first + 1;
	// Too few closed months to average: say nothing rather than promise one.
	if (count < MIN_AVERAGE_MONTHS) return null;
	const byMonth = new Map(
		rows.map((row) => {
			const [year, month] = row.monthKey.split("-").map(Number);
			return [year * 12 + month - 1, row.totalCents];
		}),
	);
	let total = 0;
	for (let m = first; m <= last; m++) total += byMonth.get(m) ?? 0;
	const named = (index: number) => {
		const date = new Date(2000, 0, 1);
		date.setFullYear(Math.floor(index / 12), index % 12, 1);
		return date;
	};
	const [head, tail] = [named(first), named(last)];
	const range =
		head.getFullYear() === tail.getFullYear()
			? between(monthShort(head), monthShort(tail))
			: between(
					`${monthShort(head)} ${head.getFullYear()}`,
					`${monthShort(tail)} ${tail.getFullYear()}`,
				);
	return `Average ${formatCurrency(Math.round(total / count))}/month across ${range}.`;
}

interface Wording {
	/** Completes "€45.23 above …" in the strip. */
	basis: string;
	/** The same, in the header. */
	headlineBasis: string;
	subtitle: string;
}

function wordingFor(plan: ComparisonPlan, comparison: Span): Wording {
	const days = daysIn(comparison.from, comparison.to);
	switch (plan.mode) {
		case "same-dates-last-month":
			return {
				basis: "the same dates last month",
				headlineBasis: `the same dates in ${monthLong(comparison.from)}`,
				subtitle: "Comparison uses the same dates each month.",
			};
		case "previous-month": {
			const name = monthLong(comparison.from);
			return {
				basis: name,
				headlineBasis: name,
				subtitle: "Compared with the month before.",
			};
		}
		case "previous-months": {
			const basis = `the previous ${plan.months} months`;
			return {
				basis,
				headlineBasis: basis,
				subtitle: `Compared with the ${days} days before, the same length.`,
			};
		}
		case "same-dates-last-year":
			return {
				basis: "the same dates last year",
				headlineBasis: "the same dates last year",
				subtitle: "Comparison uses the same dates last year.",
			};
		default: {
			const basis = `the previous ${days} days`;
			return {
				basis,
				headlineBasis: basis,
				subtitle: `Compared with the previous ${days} days.`,
			};
		}
	}
}

/**
 * How many receipts each side of the comparison rests on, so a gap that comes
 * from few saved receipts doesn't read as a drop in spending. "So far" and "by
 * this date" are only said of a month or a year still running: a rolling
 * window is already as long as the one before it.
 */
function receiptCounts(
	{ mode, months, selected }: ComparisonPlan,
	comparison: Span,
	selectedCount: number,
	comparisonCount: number,
): string {
	const receipts = describeCount(selectedCount, "receipt");
	const month = monthLong(comparison.from);
	switch (mode) {
		case "same-dates-last-month":
			return selected.inProgress
				? `${receipts} so far, ${comparisonCount} by this date in ${month}`
				: `${receipts}, ${comparisonCount} on the same dates in ${month}`;
		case "previous-month":
			return `${receipts} in ${monthLong(selected.from)}, ${comparisonCount} in ${month}`;
		case "previous-months":
			return `${receipts}, ${comparisonCount} in the previous ${months} months`;
		case "same-dates-last-year":
			return selected.inProgress
				? `${receipts} so far, ${comparisonCount} by this date last year`
				: `${receipts} this year, ${comparisonCount} last year`;
		default: {
			const days = daysIn(comparison.from, comparison.to);
			return days === 1
				? `${receipts}, ${comparisonCount} the day before`
				: `${receipts}, ${comparisonCount} in the previous ${days} days`;
		}
	}
}

export interface PeriodComparisonInput {
	plan: ComparisonPlan;
	selectedTotals: Totals;
	/** `null` when the plan has nothing to compare with. */
	comparisonTotals: Totals | null;
	/** The selected period's spend per month, for the average. */
	monthlyRows: MonthlySpendRow[];
	/** The biggest category, for a lifetime summary. */
	topSpend: { label: string; cents: number } | null;
	firstReceiptDate: Date;
	now: Date;
}

/**
 * The panel's content, or `null` when the period has no receipts — the panel
 * says so itself and offers an upload.
 *
 * With nothing usable to compare against (All time, or a comparison span that
 * holds no receipts) it draws the period alone and says why, rather than print
 * "€X above €0".
 */
export function buildPeriodComparison({
	plan,
	selectedTotals,
	comparisonTotals,
	monthlyRows,
	topSpend,
	firstReceiptDate,
	now,
}: PeriodComparisonInput): PeriodComparison | null {
	if (plan.mode === "by-month") {
		throw new Error("A by-month plan is drawn by buildMonthlyColumns");
	}
	if (selectedTotals.receiptCount === 0) return null;

	const { selected } = plan;
	const comparable =
		plan.comparison !== null &&
		comparisonTotals !== null &&
		comparisonTotals.receiptCount > 0 &&
		comparisonTotals.totalSpentCents > 0;
	const comparison = comparable ? plan.comparison : null;

	const selectedCents = selectedTotals.totalSpentCents;
	const comparisonCents = comparable ? comparisonTotals.totalSpentCents : 0;
	const { ticks, ceiling } = chartScale(
		Math.max(selectedCents, comparisonCents),
	);

	const singleMonth =
		monthIndex(selected.from) === monthIndex(selected.to) &&
		plan.rangeId === "current-month";
	const names = comparison ? yearLongLabels(plan, comparison) : null;
	const selectedSpan = names?.[1] ?? barSpan(selected);
	// Only this month, on a phone, says "to date" on the bar: a range's dates
	// already end today, and the hatch and the strip say it is in progress.
	const selectedLabel =
		selected.inProgress && singleMonth
			? `${monthShort(selected.from)} to date`
			: selectedSpan;

	const bar = (
		id: ComparisonBar["id"],
		span: Span,
		label: string,
		wideLabel: string,
		totals: Totals,
		inProgress: boolean,
	): ComparisonBar => ({
		id,
		label,
		wideLabel,
		datesText: datesText(span),
		valueText: formatCurrency(totals.totalSpentCents),
		heightFraction: totals.totalSpentCents / ceiling,
		inProgress,
		receiptCount: totals.receiptCount,
	});

	const selectedBar = bar(
		"selected",
		selected,
		selectedLabel,
		selectedSpan,
		selectedTotals,
		selected.inProgress,
	);
	const note = plan.monthlyAverage
		? monthlyAverageNote(selected, monthlyRows, firstReceiptDate, now)
		: null;

	const lead = selected.inProgress
		? plan.rangeId === "year-to-date"
			? "This year is in progress"
			: `${monthLong(now)} is in progress`
		: null;
	const progressLine = lead ? `${lead}.` : null;

	if (comparison === null || comparisonTotals === null) {
		const summary =
			plan.rangeId === "all-time"
				? `${formatCurrency(selectedCents)} across ${describeCount(selectedTotals.receiptCount, "receipt")}`
				: plan.mode === "none"
					? "No equivalent dates to compare with"
					: "No comparable period yet";
		const detail =
			plan.rangeId === "all-time"
				? [
						`From ${firstReceiptDate.getDate()} ${monthShort(firstReceiptDate)} ${firstReceiptDate.getFullYear()} to today`,
						topSpend
							? `Most spent: ${topSpend.label} · ${formatCurrency(topSpend.cents)}`
							: null,
					]
						.filter(Boolean)
						.join(" · ")
				: plan.mode === "none"
					? plan.rangeId === "year-to-date"
						? "Last year had no 29 Feb."
						: "Last month is shorter than this one."
					: "Add more receipts to compare spending over time.";
		return {
			kind: "comparison",
			bars: [selectedBar],
			ticks,
			strip: {
				kind: "info",
				sentence: lead ? `${lead}. ${summary}.` : `${summary}.`,
				counts: null,
				detail,
				note,
				compactSentence: `${summary}.`,
			},
			headline: null,
			subtitle: null,
			chartLabel: `Spend, ${datesText(selected)}`,
		};
	}

	const wording = wordingFor(plan, comparison);
	const comparisonLabel = names?.[0] ?? barSpan(comparison);
	const difference = selectedCents - comparisonCents;
	const percent = Math.round((Math.abs(difference) / comparisonCents) * 100);
	const kind: Exclude<StripKind, "info"> =
		Math.abs(difference) <= comparisonCents * SAME_TOLERANCE
			? "same"
			: difference > 0
				? "above"
				: "below";
	const amount = formatCurrency(Math.abs(difference));
	const showPercent =
		kind !== "same" && percent > 0 && comparisonCents >= MIN_PERCENT_BASE_CENTS;
	const measured = (basis: string) =>
		kind === "same"
			? `About the same as ${basis}`
			: showPercent
				? `${amount}, ${percent}% ${kind} ${basis}`
				: `${amount} ${kind} ${basis}`;
	const counts = receiptCounts(
		plan,
		comparison,
		selectedTotals.receiptCount,
		comparisonTotals.receiptCount,
	);
	const detail = `Compared with ${datesText(comparison)}`;

	return {
		kind: "comparison",
		ticks,
		bars: [
			bar(
				"comparison",
				comparison,
				comparisonLabel,
				comparisonLabel,
				comparisonTotals,
				false,
			),
			selectedBar,
		],
		strip: {
			kind,
			sentence: `${lead ? `${lead} · ` : ""}${measured(wording.basis)}.`,
			counts,
			detail,
			note,
			compactSentence: progressLine,
		},
		headline: {
			kind,
			sentence: measured(wording.headlineBasis),
			counts,
			detail,
		},
		subtitle: wording.subtitle,
		chartLabel: `Spend, ${datesText(selected)} against ${datesText(comparison)}`,
	};
}

export interface MonthColumn {
	/** `YYYY-MM`. */
	monthKey: string;
	/** Under the column — "May". */
	label: string;
	/** The tooltip's heading, and the column's name for a screen reader — "May 2026". */
	title: string;
	/** Exact figure, with cents — the tooltip's. */
	valueText: string;
	/** Whole euros, printed over the column where there is room — "€303". */
	shortValueText: string;
	/** 0–1 of the chart's ceiling — the top tick. */
	heightFraction: number;
	receiptCount: number;
	/** The current month, still running — hatched and labelled "to date". */
	inProgress: boolean;
}

/** Last 6 months' panel content: one column per calendar month, oldest first. */
export interface MonthlyColumns {
	kind: "months";
	columns: MonthColumn[];
	/** The scale down the left, zero first. */
	ticks: ComparisonTick[];
	/** The month in progress and the monthly average — `null` with neither to say. */
	strip: ComparisonStrip | null;
	/** Names the chart for assistive tech. */
	chartLabel: string;
}

/** What "Monthly spending" draws for a period. */
export type MonthlySpending = PeriodComparison | MonthlyColumns;

export interface MonthlyColumnsInput {
	plan: ComparisonPlan;
	selectedTotals: Totals;
	/** The selected period's spend per month — the columns. */
	monthlyRows: MonthlySpendRow[];
	firstReceiptDate: Date;
	now: Date;
}

/**
 * One column per calendar month the period touches, oldest → newest, or
 * `null` when the period has no receipts. A month with none keeps its slot —
 * no column, its label kept — so the columns stay evenly spaced and a gap
 * reads as a gap. The current month is hatched and labelled "to date", so a
 * month that has barely started doesn't read as a drop.
 */
export function buildMonthlyColumns({
	plan,
	selectedTotals,
	monthlyRows,
	firstReceiptDate,
	now,
}: MonthlyColumnsInput): MonthlyColumns | null {
	if (selectedTotals.receiptCount === 0) return null;

	const { selected } = plan;
	const byKey = new Map(monthlyRows.map((row) => [row.monthKey, row]));
	const keys = monthKeysInRange(selected.from, selected.to);
	const { ticks, ceiling } = chartScale(
		Math.max(0, ...keys.map((key) => byKey.get(key)?.totalCents ?? 0)),
	);

	const columns = keys.map((monthKey): MonthColumn => {
		const [year, month] = monthKey.split("-").map(Number);
		const date = new Date(year, month - 1, 1);
		const row = byKey.get(monthKey);
		const cents = row?.totalCents ?? 0;
		return {
			monthKey,
			label: monthShort(date),
			title: `${monthLong(date)} ${year}`,
			valueText: formatCurrency(cents),
			shortValueText: formatWholeCurrency(cents),
			heightFraction: Math.max(0, cents) / ceiling,
			receiptCount: row?.receiptCount ?? 0,
			inProgress: selected.inProgress && monthIndex(date) === monthIndex(now),
		};
	});

	const progress = selected.inProgress
		? `${monthLong(now)} is in progress.`
		: null;
	const note = plan.monthlyAverage
		? monthlyAverageNote(selected, monthlyRows, firstReceiptDate, now)
		: null;
	const lines = [progress, note].filter((line) => line !== null);

	return {
		kind: "months",
		columns,
		ticks,
		strip:
			lines.length === 0
				? null
				: {
						kind: "info",
						sentence: lines[0],
						counts: null,
						detail: null,
						note: lines[1] ?? null,
						// No header box carries anything for this view, so a phone gets
						// the average too.
						compactSentence: lines.join(" "),
					},
		chartLabel: `Spend by month, ${datesText(selected)}`,
	};
}
