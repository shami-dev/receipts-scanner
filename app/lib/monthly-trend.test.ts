import { describe, expect, it } from "vitest";
import { formatCurrency } from "~/lib/format";
import {
	buildMonthlyTrend,
	type MonthlySpendRow,
	monthShortLabel,
} from "~/lib/monthly-trend";

const now = new Date(2026, 7, 21); // 21 Aug 2026
const eur = formatCurrency;

function row(
	monthKey: string,
	totalCents: number,
	receiptCount: number,
): MonthlySpendRow {
	return { monthKey, totalCents, receiptCount };
}

function monthlySeries(
	start: Date,
	count: number,
	cents: number,
): MonthlySpendRow[] {
	return Array.from({ length: count }, (_, m) => {
		const d = new Date(start.getFullYear(), start.getMonth() + m, 1);
		const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
		return row(key, cents, 1);
	});
}

describe("monthShortLabel", () => {
	it("maps a YYYY-MM key to its short month name", () => {
		expect(monthShortLabel("2026-08")).toBe("Aug");
		expect(monthShortLabel("2025-12")).toBe("Dec");
	});
});

describe("buildMonthlyTrend", () => {
	const q2 = [
		row("2026-06", 1_000, 2),
		row("2026-07", 2_000, 3),
		row("2026-08", 500, 1),
	];

	it("draws one column per calendar month in range, zero-spend months included", () => {
		const trend = buildMonthlyTrend(
			[row("2026-06", 1_000, 2), row("2026-08", 500, 1)],
			new Date(2026, 5, 1),
			now,
			false,
			now,
		);
		expect(trend.show).toBe(true);
		expect(trend.columns.map((c) => c.label)).toEqual(["Jun", "Jul", "Aug"]);
		expect(trend.columns[1].heightFraction).toBe(0);
		expect(trend.rangeText).toBe("Jun – Aug");
	});

	it("reconciles the footer to the visible sum for an un-clipped range", () => {
		const trend = buildMonthlyTrend(q2, new Date(2026, 5, 1), now, false, now);
		expect(trend.footer).toBe(
			`These 3 months sum to ${eur(3_500)}, the total above.`,
		);
	});

	it("labels every non-zero column and emphasises the tallest and the current one", () => {
		const trend = buildMonthlyTrend(q2, new Date(2026, 5, 1), now, false, now);
		const [jun, jul, aug] = trend.columns;
		expect(jun.valueLabel).toBe(eur(1_000));
		expect(jul.valueLabel).toBe(eur(2_000)); // tallest
		expect(aug.valueLabel).toBe(eur(500)); // current
		expect(jun.emphasis).toBe(false);
		expect(jul.emphasis).toBe(true);
		expect(aug.emphasis).toBe(true);
		expect(aug.inProgress).toBe(true);
		expect(jul.inProgress).toBe(false);
		expect(trend.tableRows[2].note).toBe(" · so far");
	});

	it("leaves a zero-spend month unlabelled so no €0.00 floats above an absent bar", () => {
		const trend = buildMonthlyTrend(
			[row("2026-06", 1_000, 2), row("2026-08", 500, 1)],
			new Date(2026, 5, 1),
			now,
			false,
			now,
		);
		expect(trend.columns[1].label).toBe("Jul");
		expect(trend.columns[1].valueLabel).toBeUndefined();
		expect(trend.columns[1].emphasis).toBe(false);
	});

	it("clips a range wider than 12 months and names the record length", () => {
		const trend = buildMonthlyTrend(
			monthlySeries(new Date(2025, 5, 1), 15, 1_000),
			new Date(2025, 5, 1),
			now,
			true,
			now,
		);
		expect(trend.columns).toHaveLength(12);
		expect(trend.columns[0].label).toBe("Sep"); // Sep 2025
		expect(trend.footer).toBe(
			`These 12 months sum to ${eur(12_000)}, the last 12 of 15 months on record.`,
		);
	});

	it("says 'in this range' when a long custom range is clipped", () => {
		const trend = buildMonthlyTrend(
			monthlySeries(new Date(2025, 5, 1), 14, 1_000),
			new Date(2025, 5, 1),
			new Date(2026, 6, 31), // Jul 2026 — 14 months of range
			false,
			now,
		);
		expect(trend.footer).toBe(
			`These 12 months sum to ${eur(12_000)}, the last 12 of 14 months in this range.`,
		);
	});

	it("uses 'figures' for a single-month range", () => {
		const trend = buildMonthlyTrend(
			[row("2026-08", 4_250, 5)],
			new Date(2026, 7, 1),
			now,
			false,
			now,
		);
		expect(trend.rangeText).toBe("Aug");
		expect(trend.footer).toBe(
			`These figures sum to ${eur(4_250)}, the total above.`,
		);
	});

	it("returns the empty state when the visible window holds no spend", () => {
		const trend = buildMonthlyTrend([], new Date(2026, 5, 1), now, false, now);
		expect(trend.show).toBe(false);
		expect(trend.columns).toEqual([]);
	});
});
