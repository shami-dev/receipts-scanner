import { endOfDay } from "~/lib/date-range";
import { formatCurrency, formatWholeCurrency } from "~/lib/format";
import { receiptsHrefForRange } from "~/lib/receipts-link";

export interface MonthlySpendRow {
	/** `YYYY-MM`, local time — see `monthKeyOf` in `~/lib/date-range`. */
	monthKey: string;
	totalCents: number;
	receiptCount: number;
}

export type TrendGranularity = "month" | "quarter";

/** What "By month" is drawn over — see {@link getTrendWindow}. */
export interface TrendWindow {
	from: Date;
	to: Date;
	granularity: TrendGranularity;
	/** The window's first and last month as `YYYY-MM` keys, both inclusive. */
	startKey: string;
	endKey: string;
	/**
	 * The first receipt cut the window's twelve-month lead-in short — the meta
	 * line's "since your first receipt". Only a monthly window can be: a period
	 * long enough to go quarterly has no lead-in to cut.
	 */
	shortenedByFirstReceipt: boolean;
}

/** One line of text under a slot, and the year under it where one is due. */
export interface TrendAxisText {
	label: string;
	/**
	 * A shorter `label` for a plot too narrow for it — a folded run's initials,
	 * `M–J`. `null` when the label fits at any width.
	 */
	compact: string | null;
	year: string | null;
}

/**
 * A slot's axis text per width: `wide` from `sm` up, `narrow` below it. `null`
 * leaves the slot unlabelled at that width — a dense axis labels only some.
 */
export interface TrendSlotAxis {
	wide: TrendAxisText | null;
	narrow: TrendAxisText | null;
}

/** One month or quarter, drawn as a column. */
export interface TrendBucketSlot {
	kind: "bucket";
	id: string;
	/** The column's full accessible label — `August 2026`, `Q3 2026 · so far`. */
	title: string;
	/** The bare period name, no year — `September`, `Q3`. The receipts link's "from …". */
	monthLabel: string;
	/** The exact figure, with cents — the accessible reading a reader compares against another. */
	valueText: string;
	/** The figure printed above the bar — whole euros, no cents, matching the axis; a scale mark, not a reading. */
	compactValueText: string;
	/** 0–1 of the chart's ceiling (the top tick). */
	heightFraction: number;
	inProgress: boolean;
	axis: TrendSlotAxis;
	/** How many receipts this slot's figure was drawn from. */
	receiptCount: number;
	/** `/receipts` filtered to exactly this slot's span, or `null` with nothing to show there. */
	receiptsHref: string | null;
}

/** A run of two or more buckets with no receipts, folded into one narrow slot. */
export interface TrendGapSlot {
	kind: "gap";
	id: string;
	/** The slot's accessible label, in short names — `Mar – Jun 2025`. */
	title: string;
	/** How many buckets the slot stands for. */
	buckets: number;
	axis: TrendSlotAxis;
}

export type TrendSlot = TrendBucketSlot | TrendGapSlot;

export interface TrendTick {
	cents: number;
	label: string;
	/** 0–1 of the chart's ceiling; the last tick is 1. */
	fraction: number;
}

/** The average of the complete buckets, printed beside the panel's meta line. */
export interface TrendAverage {
	cents: number;
	/** Printed next to the period, e.g. "Average 313 €". */
	label: string;
	/** Read to a screen reader alongside the chart. */
	description: string;
}

/** The selected period as a shaded run of slots, `start`–`end` inclusive. */
export interface TrendBand {
	start: number;
	end: number;
	label: string;
}

export interface MonthlyTrend {
	slots: TrendSlot[];
	ticks: TrendTick[];
	/** The mean of the complete buckets on record, or `null` with none yet. */
	average: TrendAverage | null;
	/** The selected period's slots; `null` when it would shade every slot. */
	band: TrendBand | null;
	metaText: string;
	/** Names the column list for assistive tech. */
	chartLabel: string;
	/** `PanelEmpty`'s copy when there is nothing to draw. */
	emptyText: string;
	show: boolean;
}

/** The fewest months the window spans — a single month has nothing to compare with. */
export const TREND_MIN_MONTHS = 12;

/** The most months drawn one column each; a longer window goes quarterly. */
export const TREND_MAX_MONTHLY = 24;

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

/**
 * Months are counted as `year × 12 + month` internally. A `YYYY-MM` key only
 * sorts as a string while every year has four digits, and a garbled receipt
 * date can have three.
 */
function indexOfKey(key: string): number {
	const [year, month] = key.split("-").map(Number);
	return year * 12 + month - 1;
}

function indexOfDate(date: Date): number {
	return date.getFullYear() * 12 + date.getMonth();
}

/** The same key `monthKeyOf` makes for a date in that month. */
function keyOfIndex(index: number): string {
	return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const yearOf = (index: number) => Math.floor(index / 12);
const longMonth = (index: number) => MONTH_NAMES[index % 12];
const shortMonth = (index: number) => longMonth(index).slice(0, 3);
const quarterNumber = (index: number) => Math.floor((index % 12) / 3) + 1;

/** `setFullYear`, not the constructor, which reads a year under 100 as 19xx. */
function monthBoundary(index: number, end: boolean): Date {
	const date = new Date(2000, 0, 1);
	if (end) {
		date.setFullYear(yearOf(index), (index % 12) + 1, 0);
		date.setHours(23, 59, 59, 999);
	} else {
		date.setFullYear(yearOf(index), index % 12, 1);
		date.setHours(0, 0, 0, 0);
	}
	return date;
}

/**
 * The window "By month" is drawn over, anchored to the page's selected period:
 *
 * 1. It ends at the selection's last month, but never after the current one.
 *    A period that ends before the first receipt has nothing to chart: `null`.
 * 2. It spans the selection — from the first receipt, if that is later — and
 *    at least {@link TREND_MIN_MONTHS}, so a short period is seen against the
 *    months that led up to it.
 * 3. It never starts before the first receipt's month — or, counted in
 *    quarters, that month's quarter: the months before it are empty because
 *    nothing was on record, not because nothing was spent.
 * 4. Longer than {@link TREND_MAX_MONTHLY} months, it counts in whole calendar
 *    quarters instead: the start moves back to its quarter's first month and the
 *    end forward to its quarter's last (still never past the current month), so
 *    no column is cut short by where the selection happens to fall.
 */
export function getTrendWindow(
	selected: { from: Date; to: Date },
	firstReceiptDate: Date,
	now: Date,
): TrendWindow | null {
	const first = indexOfDate(firstReceiptDate);
	const current = indexOfDate(now);
	const end = Math.min(indexOfDate(selected.to), current);
	if (end < first) return null;

	const selectionStart = Math.max(indexOfDate(selected.from), first);
	const span = end - selectionStart + 1;
	const unclamped = end - (Math.max(TREND_MIN_MONTHS, span) - 1);
	const start = Math.max(unclamped, first);

	const granularity: TrendGranularity =
		end - start + 1 > TREND_MAX_MONTHLY ? "quarter" : "month";
	const windowStart =
		granularity === "quarter" ? Math.floor(start / 3) * 3 : start;
	const windowEnd =
		granularity === "quarter"
			? Math.min(Math.floor(end / 3) * 3 + 2, current)
			: end;

	const lastDay = monthBoundary(windowEnd, true);
	const endOfToday = endOfDay(now);
	return {
		from: monthBoundary(windowStart, false),
		to: lastDay < endOfToday ? lastDay : endOfToday,
		granularity,
		startKey: keyOfIndex(windowStart),
		endKey: keyOfIndex(windowEnd),
		shortenedByFirstReceipt: unclamped < first,
	};
}

/** Round steps a gridline may sit on, per power of ten. */
const STEP_MULTIPLIERS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** Gridlines above the baseline the axis aims for — it lands on 2 or 3. */
const TARGET_INTERVALS = 3;

/**
 * Evenly spaced gridline values in cents, from zero up to the first round step
 * at or above `maxCents` — `39 800` → `[0, 15 000, 30 000, 45 000]`. The top
 * tick is the chart's ceiling, so the tallest column never touches the frame
 * and every gridline is a whole number of euros (at least €10 apart).
 */
export function axisTicks(maxCents: number): number[] {
	const raw = Math.max(maxCents, 1) / TARGET_INTERVALS;
	const magnitude = Math.max(1_000, 10 ** Math.floor(Math.log10(raw)));
	const step =
		STEP_MULTIPLIERS.map((m) => Math.round(m * magnitude)).find(
			(s) => s >= raw,
		) ?? 10 * magnitude;
	// `floor + 1`, not `ceil`: a maximum sitting exactly on a step (450 € on a
	// 150 € step) gets one more gridline above it rather than touching the top.
	const intervals = Math.floor(Math.max(maxCents, 0) / step) + 1;
	return Array.from({ length: intervals + 1 }, (_, i) => i * step);
}

/** One month or calendar quarter of the window, before folding. */
interface Bucket {
	/** The first month the bucket covers — for a quarter, its quarter's first. */
	first: number;
	cents: number;
	receipts: number;
	inProgress: boolean;
	inBand: boolean;
}

/**
 * A span of months or quarters as the meta line, a slot's accessible label,
 * or the empty state names it: `September 2026`, `August – September 2026`.
 */
function describeSpan(
	start: number,
	end: number,
	name: (index: number) => string,
): string {
	const startName = name(start);
	const endName = name(end);
	if (startName === endName && yearOf(start) === yearOf(end)) {
		return `${endName} ${yearOf(end)}`;
	}
	return yearOf(start) === yearOf(end)
		? `${startName} – ${endName} ${yearOf(end)}`
		: `${startName} ${yearOf(start)} – ${endName} ${yearOf(end)}`;
}

const quarterName = (index: number) => `Q${quarterNumber(index)}`;

/**
 * A slot's label at one width, or `null` to leave it blank there.
 *
 * - **Up to 12 slots** every slot is labelled: a month by its short name (its
 *   initial below `sm`), a quarter as `Q3`, a folded run by its two ends —
 *   `Mar–Jun`, or `M–J` below `sm`.
 * - **More months than that** thin out to every other month from `sm` up and to
 *   Jan / Apr / Jul / Oct below it. Counting from January rather than from the
 *   first column keeps two labels from ever landing side by side. A folded run
 *   goes unlabelled — its two-month label is wider than its slot — and its
 *   break mark and accessible label say what it covers.
 * - **Quarters** are narrow enough to label every one up to 20 slots from `sm`
 *   (12 below it); past that, Q1 and Q3 (Q1 alone below `sm`).
 */
function labelText(
	group: Bucket[],
	granularity: TrendGranularity,
	wide: boolean,
	count: number,
): string | null {
	const head = group[0].first;
	const tail = group[group.length - 1].first;
	const folded = group.length > 1;

	if (granularity === "month") {
		const dense = count > TREND_MIN_MONTHS;
		if (folded) {
			if (dense) return null;
			return wide
				? `${shortMonth(head)}–${shortMonth(tail)}`
				: `${shortMonth(head)[0]}–${shortMonth(tail)[0]}`;
		}
		if (!dense) return wide ? shortMonth(head) : shortMonth(head)[0];
		return (head % 12) % (wide ? 2 : 3) === 0 ? shortMonth(head) : null;
	}

	const dense = count > (wide ? 20 : 12);
	if (folded) {
		if (dense) return null;
		return wide
			? `${quarterName(head)}–${quarterName(tail)}`
			: `${quarterName(head)}–${quarterNumber(tail)}`;
	}
	if (!dense) return quarterName(head);
	const shown = wide
		? quarterNumber(head) % 2 === 1
		: quarterNumber(head) === 1;
	return shown ? quarterName(head) : null;
}

/**
 * Every slot's axis text at one width. A year is printed under the first
 * labelled slot and wherever the year changes from the labelled slot before —
 * under a January or a Q1, or under the first label after a year that began in
 * an unlabelled slot. A folded run counts as the year it ends in. A year gives
 * way to one printed in the very next slot — the first slot's beside a January,
 * a folded year's beside the Q1 after it: two years side by side overlap in a
 * phone's 20px slots, and the later one is the boundary.
 *
 * A window that sits inside one calendar year gets **no** year line: there is no
 * boundary to mark, and a lone "2026" under the first of two columns reads as
 * though only that column is 2026. The meta line names the year instead.
 */
function axisTexts(
	groups: Bucket[][],
	granularity: TrendGranularity,
	wide: boolean,
): (TrendAxisText | null)[] {
	const last = groups[groups.length - 1];
	const spansYears =
		yearOf(groups[0][0].first) !== yearOf(last[last.length - 1].first);
	let previousYear: number | null = null;
	const texts = groups.map((group): TrendAxisText | null => {
		const label = labelText(group, granularity, wide, groups.length);
		if (label === null) return null;
		const year = yearOf(group[group.length - 1].first);
		const printed = spansYears && year !== previousYear;
		previousYear = year;
		// Two month names outgrow a folded run's slot in a narrow plot, so its
		// wide label carries the initials to fall back on.
		const compact =
			wide && granularity === "month" && group.length > 1
				? labelText(group, granularity, false, groups.length)
				: null;
		return { label, compact, year: printed ? String(year) : null };
	});

	return texts.map((text, i) =>
		text?.year && texts[i + 1]?.year ? { ...text, year: null } : text,
	);
}

function emptyTrend(emptyText: string): MonthlyTrend {
	return {
		slots: [],
		ticks: [],
		average: null,
		band: null,
		metaText: "",
		chartLabel: "",
		emptyText,
		show: false,
	};
}

/**
 * "By month" over {@link getTrendWindow}: one slot per month, or per quarter
 * past {@link TREND_MAX_MONTHLY} months.
 *
 * - **Folds**: a run of two or more buckets with no receipts becomes one gap
 *   slot, so a long quiet stretch doesn't take up the chart; a single empty
 *   bucket keeps its column, at zero. The in-progress bucket never folds (its
 *   receipts may just not be in yet), and a run splits where the band starts or
 *   ends, so the band always covers whole slots.
 * - **Average**: the mean of the *complete* buckets, those that closed before
 *   the current one and start at or after the first receipt's month. That
 *   leaves out the in-progress bucket and a quarter the first receipt landed
 *   partway into, both of which would drag the line down. A folded bucket
 *   counts, at zero: nothing was spent, and the record was already running.
 * - **Band**: the slots the selected period touches, or none when that is every
 *   slot and there is nothing to set it apart from.
 *
 * `show` is false when the period ends before the first receipt, or when no
 * bucket in the window holds a receipt.
 */
export function buildMonthlyTrend(
	monthly: MonthlySpendRow[],
	selected: { from: Date; to: Date },
	firstReceiptDate: Date,
	now: Date,
): MonthlyTrend {
	const window = getTrendWindow(selected, firstReceiptDate, now);
	if (window === null) {
		return emptyTrend("Your first receipt comes after this period.");
	}

	const { granularity } = window;
	const size = granularity === "quarter" ? 3 : 1;
	const start = indexOfKey(window.startKey);
	const end = indexOfKey(window.endKey);
	const current = indexOfDate(now);
	const firstReceipt = indexOfDate(firstReceiptDate);
	const selectedFrom = indexOfDate(selected.from);
	const selectedTo = indexOfDate(selected.to);
	const span = describeSpan(
		start,
		end,
		granularity === "quarter" ? quarterName : longMonth,
	);
	// The meta line's own span, in short month names — "Aug – Sep 2026" reads
	// better beside the average than the full "August – September 2026".
	const metaSpan = describeSpan(
		start,
		end,
		granularity === "quarter" ? quarterName : shortMonth,
	);

	const byMonth = new Map(
		monthly.map((row) => [indexOfKey(row.monthKey), row]),
	);
	const buckets: Bucket[] = [];
	for (let month = start; month <= end; month += size) {
		const last = Math.min(month + size - 1, end);
		let cents = 0;
		let receipts = 0;
		for (let m = month; m <= last; m++) {
			cents += byMonth.get(m)?.totalCents ?? 0;
			receipts += byMonth.get(m)?.receiptCount ?? 0;
		}
		buckets.push({
			first: month,
			cents,
			receipts,
			inProgress: month <= current && current < month + size,
			inBand: month <= selectedTo && last >= selectedFrom,
		});
	}

	if (buckets.every((bucket) => bucket.receipts === 0)) {
		return emptyTrend(`No receipts in ${span}.`);
	}

	const foldable = (bucket: Bucket) =>
		bucket.receipts === 0 && !bucket.inProgress;
	const groups: Bucket[][] = [];
	let i = 0;
	while (i < buckets.length) {
		let j = i + 1;
		if (foldable(buckets[i])) {
			while (
				j < buckets.length &&
				foldable(buckets[j]) &&
				buckets[j].inBand === buckets[i].inBand
			) {
				j++;
			}
		}
		groups.push(buckets.slice(i, j));
		i = j;
	}

	const ticks = axisTicks(
		buckets.reduce((max, bucket) => Math.max(max, bucket.cents), 0),
	);
	const ceiling = ticks[ticks.length - 1];

	const complete = buckets.filter(
		(bucket) =>
			bucket.first + size - 1 < current && bucket.first >= firstReceipt,
	);
	const averageCents =
		complete.length > 0
			? Math.round(
					complete.reduce((sum, bucket) => sum + bucket.cents, 0) /
						complete.length,
				)
			: null;
	const quiet = complete.filter((bucket) => bucket.receipts === 0).length;

	const longName = granularity === "quarter" ? quarterName : longMonth;
	const wide = axisTexts(groups, granularity, true);
	const narrow = axisTexts(groups, granularity, false);
	const slots = groups.map((group, index): TrendSlot => {
		const axis = { wide: wide[index], narrow: narrow[index] };
		const head = group[0];
		if (group.length === 1) {
			const title = describeSpan(head.first, head.first, longName);
			return {
				kind: "bucket",
				id: keyOfIndex(head.first),
				title: head.inProgress ? `${title} · so far` : title,
				monthLabel: longName(head.first),
				valueText: formatCurrency(head.cents),
				compactValueText: formatWholeCurrency(head.cents),
				heightFraction: head.cents / ceiling,
				inProgress: head.inProgress,
				axis,
				receiptCount: head.receipts,
				receiptsHref:
					head.receipts > 0
						? receiptsHrefForRange(
								monthBoundary(head.first, false),
								monthBoundary(head.first + size - 1, true),
							)
						: null,
			};
		}
		const tail = group[group.length - 1];
		return {
			kind: "gap",
			id: `gap-${keyOfIndex(head.first)}`,
			// Short names, matching the axis labels this run replaces.
			title: describeSpan(
				head.first,
				tail.first,
				granularity === "quarter" ? quarterName : shortMonth,
			),
			buckets: group.length,
			axis,
		};
	});

	const inBand = groups.map((group) => group[0].inBand);
	const bandStart = inBand.indexOf(true);
	const bandEnd = inBand.lastIndexOf(true);
	const band: TrendBand | null =
		bandStart === -1 || (bandStart === 0 && bandEnd === groups.length - 1)
			? null
			: { start: bandStart, end: bandEnd, label: "your period" };

	const metaText =
		granularity === "quarter" ? `${metaSpan} · by quarter` : metaSpan;

	return {
		slots,
		ticks: ticks.map((value) => ({
			cents: value,
			label: formatWholeCurrency(value),
			fraction: value / ceiling,
		})),
		average:
			averageCents === null
				? null
				: {
						cents: averageCents,
						label:
							granularity === "quarter"
								? `Average / quarter ${formatWholeCurrency(averageCents)}`
								: `Average ${formatWholeCurrency(averageCents)}`,
						description: `Average of ${complete.length} complete ${granularity}${
							complete.length === 1 ? "" : "s"
						}${quiet > 0 ? ` (${quiet} with no receipts)` : ""}: ${formatCurrency(averageCents)}`,
					},
		band,
		metaText,
		chartLabel: `Spend per ${granularity}, ${span}`,
		emptyText: "",
		show: true,
	};
}
