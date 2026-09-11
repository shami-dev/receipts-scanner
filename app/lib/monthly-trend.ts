import type {
	ColumnChartBand,
	ColumnChartColumn,
	ColumnChartReference,
	ColumnChartTick,
} from "~/components/dashboard/column-chart";
import {
	type DateRange,
	getTrailingMonthsRange,
	monthKeyOf,
	monthKeysInRange,
} from "~/lib/date-range";
import { formatCurrency, formatWholeCurrency } from "~/lib/format";

export interface MonthlySpendRow {
	/** `YYYY-MM`, local time — see `monthKeyOf` in `~/lib/date-range`. */
	monthKey: string;
	totalCents: number;
	receiptCount: number;
}

export interface MonthlyTrend {
	columns: ColumnChartColumn[];
	ticks: ColumnChartTick[];
	/** The mean of the complete months on record, or `null` with none yet. */
	average: ColumnChartReference | null;
	/** The page's selected period, clipped to the window; `null` outside it. */
	band: ColumnChartBand | null;
	metaText: string;
	show: boolean;
}

/** How many calendar months "By month" always draws, the current one last. */
export const TREND_MONTHS = 12;

const TREND_WINDOW_LABEL = `Last ${TREND_MONTHS} months`;

/**
 * The window "By month" is drawn over: the trailing {@link TREND_MONTHS}
 * calendar months ending today, whatever period the rest of the page is set
 * to. It is the one panel whose value is the horizon — a chart that shrank to
 * a single column on "This month" would have nothing to compare it with — so
 * it keeps its own frame and shows the selected period as a band inside it.
 */
export function getTrendWindow(now: Date): DateRange {
	return getTrailingMonthsRange(now, TREND_MONTHS, TREND_WINDOW_LABEL);
}

function splitKey(key: string): [year: number, month: number] {
	const [year, month] = key.split("-").map(Number);
	return [year, month];
}

/** A month key's short month name — `2026-08` → `Aug`. */
export function monthShortLabel(key: string): string {
	const [year, month] = splitKey(key);
	return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
		month: "short",
	});
}

/** A month key as the tooltip names it — `2026-08` → `August 2026`. */
function monthLongLabel(key: string): string {
	const [year, month] = splitKey(key);
	return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
	});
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
	const intervals = Math.floor(maxCents / step) + 1;
	return Array.from({ length: intervals + 1 }, (_, i) => i * step);
}

const EMPTY: MonthlyTrend = {
	columns: [],
	ticks: [],
	average: null,
	band: null,
	metaText: TREND_WINDOW_LABEL,
	show: false,
};

/**
 * "By month" — one column per calendar month of {@link getTrendWindow},
 * zero-spend months included so the trend has no invisible gaps.
 *
 * - **Average**: the mean of the *complete* months — the in-progress month is
 *   left out (it would drag the line down every month until it closes), and so
 *   is every month before `firstReceiptDate`'s, which are empty because nothing
 *   was on record yet rather than because nothing was spent. A month after the
 *   first receipt with no spend does count. `null` until one month has closed.
 * - **Band**: the months `selected` touches, clipped to the window. A period
 *   entirely outside it (an old custom range) draws no band, and `metaText`
 *   says so rather than leaving the reader to look for one.
 *
 * Returns `show: false` when the window holds no spend at all — a user whose
 * receipts are all older than a year.
 */
export function buildMonthlyTrend(
	monthly: MonthlySpendRow[],
	selected: { from: Date; to: Date },
	firstReceiptDate: Date,
	now: Date,
): MonthlyTrend {
	const window = getTrendWindow(now);
	const keys = monthKeysInRange(window.from, window.to);
	const spendByKey = new Map(monthly.map((r) => [r.monthKey, r.totalCents]));
	const cents = keys.map((key) => spendByKey.get(key) ?? 0);

	if (cents.every((value) => value === 0)) return EMPTY;

	const currentKey = monthKeyOf(now);
	const firstKey = monthKeyOf(firstReceiptDate);

	const ticks = axisTicks(Math.max(...cents));
	const ceiling = ticks[ticks.length - 1];

	const complete = cents.filter(
		(_, i) => keys[i] < currentKey && keys[i] >= firstKey,
	);
	const averageCents =
		complete.length > 0
			? Math.round(complete.reduce((sum, v) => sum + v, 0) / complete.length)
			: null;

	const fromKey = monthKeyOf(selected.from);
	const toKey = monthKeyOf(selected.to);
	let start = -1;
	let end = -1;
	keys.forEach((key, i) => {
		if (key < fromKey || key > toKey) return;
		if (start === -1) start = i;
		end = i;
	});
	const band: ColumnChartBand | null =
		start === -1 ? null : { start, end, label: "your period" };

	const columns = keys.map((key, i): ColumnChartColumn => {
		const [year, month] = splitKey(key);
		const inProgress = key === currentKey;
		return {
			id: key,
			label: monthShortLabel(key),
			// The first column and every January carry the year, so a window
			// that crosses New Year says where it does.
			yearLabel: i === 0 || month === 1 ? String(year) : undefined,
			title: inProgress
				? `${monthLongLabel(key)} · so far`
				: monthLongLabel(key),
			valueText: formatCurrency(cents[i]),
			heightFraction: cents[i] / ceiling,
			inProgress,
		};
	});

	return {
		columns,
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
						label: `avg ${formatWholeCurrency(averageCents)}`,
						description: `Average of ${complete.length} complete ${
							complete.length === 1 ? "month" : "months"
						}: ${formatCurrency(averageCents)}`,
						fraction: averageCents / ceiling,
					},
		band,
		metaText:
			band === null
				? `${TREND_WINDOW_LABEL} · your period is outside them`
				: TREND_WINDOW_LABEL,
		show: true,
	};
}
