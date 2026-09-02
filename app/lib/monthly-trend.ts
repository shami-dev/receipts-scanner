import type { ColumnChartColumn } from "~/components/dashboard/column-chart";
import { monthKeyOf, monthKeysInRange } from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";

export interface MonthlySpendRow {
	/** `YYYY-MM`, local time — see `monthKeyOf` in `~/lib/date-range`. */
	monthKey: string;
	totalCents: number;
	receiptCount: number;
}

export interface MonthlyTrendRow {
	key: string;
	label: string;
	note: string;
	amount: string;
	receiptCount: number;
}

export interface MonthlyTrend {
	columns: ColumnChartColumn[];
	tableRows: MonthlyTrendRow[];
	rangeText: string;
	footer: string;
	show: boolean;
}

/** A month key's short month name — `2026-08` → `Aug`. */
export function monthShortLabel(key: string): string {
	const [year, month] = key.split("-").map(Number);
	return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
		month: "short",
	});
}

/** The most calendar months the chart draws before it clips to a trailing window. */
export const MAX_TREND_COLUMNS = 12;

const EMPTY: MonthlyTrend = {
	columns: [],
	tableRows: [],
	rangeText: "",
	footer: "",
	show: false,
};

/**
 * The monthly-spend chart and its table view. Every calendar month the range
 * touches gets a column, zero-spend months included, so the trend has no
 * invisible gaps. A range wider than {@link MAX_TREND_COLUMNS} months (any "All
 * time" with real history, or a long custom range) shows only the trailing 12
 * and the footer says so; every shorter range shows all of its months and the
 * footer reconciles their sum to the KPI "Total spent". `isAllTime` only
 * changes the clipped footer's wording.
 *
 * Returns `show: false` — the "no spend to chart" state — when the visible
 * window holds no money at all, which is the zero-receipt user.
 */
export function buildMonthlyTrend(
	monthly: MonthlySpendRow[],
	from: Date,
	to: Date,
	isAllTime: boolean,
	now: Date,
): MonthlyTrend {
	const allKeys = monthKeysInRange(from, to);
	const clipped = allKeys.length > MAX_TREND_COLUMNS;
	const visibleKeys = clipped ? allKeys.slice(-MAX_TREND_COLUMNS) : allKeys;

	const spendByKey = new Map(monthly.map((r) => [r.monthKey, r]));
	const centsByKey = visibleKeys.map((k) => spendByKey.get(k)?.totalCents ?? 0);
	const visibleTotalCents = centsByKey.reduce((sum, v) => sum + v, 0);

	if (visibleKeys.length === 0 || visibleTotalCents === 0) return EMPTY;

	const currentKey = monthKeyOf(now);
	const maxCents = Math.max(...centsByKey, 1);

	const columns = visibleKeys.map((key, i): ColumnChartColumn => {
		const cents = centsByKey[i];
		const receiptCount = spendByKey.get(key)?.receiptCount ?? 0;
		const isCurrent = key === currentKey;
		// Label only the tallest column and the in-progress one — and never a
		// zero, which would float a "€0.00" above an absent bar.
		const labelled = cents > 0 && (isCurrent || cents === maxCents);
		return {
			id: key,
			label: monthShortLabel(key),
			heightFraction: cents / maxCents,
			topLabel: labelled ? formatCurrency(cents) : undefined,
			inProgress: isCurrent,
			tip: `${monthShortLabel(key)} · ${formatCurrency(cents)} · ${receiptCount} receipt${
				receiptCount === 1 ? "" : "s"
			}${isCurrent ? " · month still in progress" : ""}`,
		};
	});

	const tableRows = visibleKeys.map(
		(key, i): MonthlyTrendRow => ({
			key,
			label: monthShortLabel(key),
			note: key === currentKey ? " · so far" : "",
			amount: formatCurrency(centsByKey[i]),
			receiptCount: spendByKey.get(key)?.receiptCount ?? 0,
		}),
	);

	const rangeText =
		visibleKeys.length > 1
			? `${monthShortLabel(visibleKeys[0])} – ${monthShortLabel(
					visibleKeys[visibleKeys.length - 1],
				)}`
			: monthShortLabel(visibleKeys[0]);

	const tail = clipped
		? `, the last ${MAX_TREND_COLUMNS} of ${allKeys.length} months ${
				isAllTime ? "on record" : "in this range"
			}.`
		: ", the total above.";
	const footer = `These ${
		visibleKeys.length === 1 ? "figures" : `${visibleKeys.length} months`
	} sum to ${formatCurrency(visibleTotalCents)}${tail}`;

	return { columns, tableRows, rangeText, footer, show: true };
}
