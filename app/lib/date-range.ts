export interface DateRange {
	from: Date;
	to: Date;
	label: string;
}

/**
 * A resolved dashboard period: a `DateRange` plus the divisor the "Average
 * month" KPI divides the period total by. `periodMonths` is a whole number for
 * every built-in preset (it carries the count the preset promises — "Last 3
 * months" is 3) and can be fractional for a custom range, where it is the
 * elapsed span expressed in average months.
 */
export interface ResolvedRange extends DateRange {
	periodMonths: number;
}

/** The `?range=` values the dashboard understands. */
export type RangeId =
	| "current-month"
	| "last-month"
	| "last-30-days"
	| "3months"
	| "6months"
	| "12months"
	| "year-to-date"
	| "all-time"
	| "custom";

export const RANGE_IDS: ReadonlySet<string> = new Set<RangeId>([
	"current-month",
	"last-month",
	"last-30-days",
	"3months",
	"6months",
	"12months",
	"year-to-date",
	"all-time",
	"custom",
]);

/**
 * Days in an average calendar month (365.2425 / 12). The custom-range "Average
 * month" divisor: a picked span of N days is N / this months of elapsed time.
 */
const AVG_MONTH_DAYS = 30.436_875;

/** The rolling window the "Last 30 days" preset covers. */
export const LAST_30_DAYS = 30;

export function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function endOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function getCurrentMonthRange(now: Date): DateRange {
	const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const from = startOfDay(firstOfThisMonth);
	const to = endOfDay(now);
	const label = now.toLocaleDateString("en-GB", {
		month: "long",
		year: "numeric",
	});
	return { from, to, label };
}

/**
 * The trailing window of `months` calendar months, ending today — 3/6/12
 * months on the dashboard's period tabs. `months = 1` is the same window as
 * `getCurrentMonthRange`.
 */
export function getTrailingMonthsRange(
	now: Date,
	months: number,
	label: string,
): DateRange {
	const firstOfWindow = new Date(
		now.getFullYear(),
		now.getMonth() - (months - 1),
		1,
	);
	const from = startOfDay(firstOfWindow);
	const to = endOfDay(now);
	return { from, to, label };
}

/**
 * The previous whole calendar month — the "Last month" preset. September's
 * "Last month" is all of August, 1st 00:00 to 31st 23:59:59.999.
 */
export function getLastMonthRange(now: Date): DateRange {
	const firstOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
	// Day 0 of this month is the last day of the previous one.
	const lastOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
	return {
		from: startOfDay(firstOfLastMonth),
		to: endOfDay(lastOfLastMonth),
		label: firstOfLastMonth.toLocaleDateString("en-GB", {
			month: "long",
			year: "numeric",
		}),
	};
}

/**
 * A rolling window of the last `days` days, ending at the end of today — the
 * "Last 30 days" preset. Unlike `getTrailingMonthsRange` this is not
 * calendar-aligned; it can start mid-month.
 */
export function getTrailingDaysRange(
	now: Date,
	days: number,
	label: string,
): DateRange {
	const start = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate() - (days - 1),
	);
	return { from: startOfDay(start), to: endOfDay(now), label };
}

export function getYearToDateRange(now: Date): DateRange {
	const firstOfJan = new Date(now.getFullYear(), 0, 1);
	return {
		from: startOfDay(firstOfJan),
		to: endOfDay(now),
		label: "Year to date",
	};
}

/** A `Date` as a local `YYYY-MM-DD` string — the shape the `?from`/`?to` params take. */
export function toDateParam(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
		d.getDate(),
	).padStart(2, "0")}`;
}

/**
 * The local day a `?from`/`?to` param names, or `undefined` when it isn't a
 * `YYYY-MM-DD` that exists. Stricter than `Date.parse`, which also reads
 * `+275760-09-13`, the last day a `Date` can hold: the end of that day isn't a
 * date at all.
 */
export function parseDateParam(value: string): Date | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return undefined;
	const y = Number(match[1]);
	const m = Number(match[2]);
	const d = Number(match[3]);
	const date = new Date(y, m - 1, d);
	// Reject overflow (`2026-02-30` rolls to March) and years before 100, which
	// `Date` reads as 19xx.
	if (
		date.getFullYear() !== y ||
		date.getMonth() !== m - 1 ||
		date.getDate() !== d
	) {
		return undefined;
	}
	return date;
}

/**
 * Whole calendar months a range touches, inclusive of both ends — Aug 21 to
 * Aug 21 is 1, Jun 1 to Aug 21 is 3. Floored at 1 so an empty or same-month
 * range never divides a total by zero.
 */
export function monthsInRange(from: Date, to: Date): number {
	const months =
		(to.getFullYear() - from.getFullYear()) * 12 +
		(to.getMonth() - from.getMonth()) +
		1;
	return Math.max(1, months);
}

/**
 * The "All time" period tab. `firstReceiptDate` comes from the database (the
 * earliest receipt on record) — `null` when the user has none yet, in which
 * case this falls back to a window with nothing in it rather than the whole
 * Unix epoch.
 */
export function getAllTimeRange(
	firstReceiptDate: Date | null,
	now: Date,
): ResolvedRange {
	if (firstReceiptDate === null) {
		return {
			from: startOfDay(now),
			to: endOfDay(now),
			label: "All time",
			periodMonths: 1,
		};
	}
	const from = startOfDay(firstReceiptDate);
	const to = endOfDay(now);
	const months = monthsInRange(from, to);
	const fromLabel = from.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
	const label = `First receipt ${fromLabel} — ${months} month${months === 1 ? "" : "s"}`;
	return { from, to, label, periodMonths: months };
}

/**
 * A single date's calendar month as a `YYYY-MM` key, in local time — the same
 * frame every other helper here works in. This is the bucket key the monthly
 * trend groups receipts by.
 */
export function monthKeyOf(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Every calendar month a range touches, as ascending `YYYY-MM` keys, both ends
 * inclusive — the monthly trend's x-axis. Months with no receipts are still
 * listed so the chart has no invisible gaps. Aug 2026 to Aug 2026 is
 * `["2026-08"]`; Nov 2025 to Feb 2026 is four keys.
 */
export function monthKeysInRange(from: Date, to: Date): string[] {
	const keys: string[] = [];
	const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
	const end = new Date(to.getFullYear(), to.getMonth(), 1);
	while (cursor <= end) {
		keys.push(monthKeyOf(cursor));
		cursor.setMonth(cursor.getMonth() + 1);
	}
	return keys;
}

export function resolveDateRange(
	rangeParam: string,
	fromParam: string,
	toParam: string,
	now: Date,
): ResolvedRange {
	switch (rangeParam) {
		case "current-month":
			return { ...getCurrentMonthRange(now), periodMonths: 1 };
		case "last-month":
			return { ...getLastMonthRange(now), periodMonths: 1 };
		case "last-30-days":
			return {
				...getTrailingDaysRange(now, LAST_30_DAYS, "Last 30 days"),
				periodMonths: 1,
			};
		case "3months":
			return {
				...getTrailingMonthsRange(now, 3, "Last 3 months"),
				periodMonths: 3,
			};
		case "6months":
			return {
				...getTrailingMonthsRange(now, 6, "Last 6 months"),
				periodMonths: 6,
			};
		case "12months":
			return {
				...getTrailingMonthsRange(now, 12, "Last 12 months"),
				periodMonths: 12,
			};
		case "year-to-date": {
			const range = getYearToDateRange(now);
			return { ...range, periodMonths: monthsInRange(range.from, range.to) };
		}
		case "custom": {
			const from = parseDateParam(fromParam);
			const lastDay = parseDateParam(toParam);
			if (!from || !lastDay || from > lastDay) {
				return { ...getCurrentMonthRange(now), periodMonths: 1 };
			}
			const to = endOfDay(lastDay);
			const label = `${from.toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" })} – ${to.toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" })}`;
			// Elapsed span in average months, not calendar months the window
			// touches — so a 30-day pick that straddles a month boundary is ~1,
			// not 2. Floored at 1 so a sub-month pick shows the raw total rather
			// than a blown-up extrapolation.
			const elapsedDays = (to.getTime() - from.getTime()) / 86_400_000;
			return {
				from,
				to,
				label,
				periodMonths: Math.max(1, elapsedDays / AVG_MONTH_DAYS),
			};
		}
		// "all-time" is resolved by the loader via `getAllTimeRange` (it needs the
		// first-receipt date), so it never reaches here; a stray value lands on
		// the current month.
		default:
			return { ...getCurrentMonthRange(now), periodMonths: 1 };
	}
}

/**
 * The "Average month" tile's sub-line. Preset windows read as a whole-month
 * span; a custom window keeps one decimal so the caption matches the divisor
 * the average is actually computed with ("Over 1.4 months", not "1 month").
 */
export function describeAverageMonth(
	rangeId: string,
	periodMonths: number,
): string {
	switch (rangeId) {
		case "current-month":
			return "This month so far";
		case "last-month":
			return "Across last month";
		case "last-30-days":
			return "Across the last 30 days";
		default: {
			const n = Number.isInteger(periodMonths)
				? String(periodMonths)
				: periodMonths.toFixed(1);
			return `Over ${n} month${periodMonths === 1 ? "" : "s"}`;
		}
	}
}
