import {
	firstDay,
	monthKey,
	monthKeyOf,
	readPeriod,
	shortMonth,
} from "~/lib/insights/period";
import type { ExportData, ExportReceipt } from "./types";

/** The whole months that go into a file, both ends included. */
export interface Span {
	from: string;
	to: string;
}

export const SPAN_NAMES = ["This month", "This year", "All"] as const;
export type SpanName = (typeof SPAN_NAMES)[number];

export const monthOfReceipt = ({ date }: ExportReceipt): string =>
	date.slice(0, 7);

/** A misread year from before those were refused ("0309") would make thousands. */
const MOST_YEARS = 20;

/**
 * Every month from the first receipt to this one, or to a later receipt, with
 * how many it has. Over too many years it is only the months with receipts.
 * None before there is a receipt.
 */
export function exportMonths({
	receipts,
	thisMonth,
}: Pick<ExportData, "receipts" | "thisMonth">): {
	key: string;
	count: number;
}[] {
	const counts = new Map<string, number>();
	for (const receipt of receipts) {
		const key = monthOfReceipt(receipt);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	if (counts.size === 0) return [];
	const keys = [...counts.keys(), thisMonth].sort();
	const last = keys[keys.length - 1];
	if (yearIn(last) - yearIn(keys[0]) > MOST_YEARS) {
		return [...new Set(keys)].map((key) => ({
			key,
			count: counts.get(key) ?? 0,
		}));
	}
	const months: { key: string; count: number }[] = [];
	for (let key = keys[0]; key <= last; key = monthAfter(key)) {
		months.push({ key, count: counts.get(key) ?? 0 });
	}
	return months;
}

const yearIn = (key: string): number => Number(key.slice(0, 4));

function monthAfter(key: string): string {
	const period = readPeriod(key);
	if (!period) throw new Error("That is no month");
	return monthKeyOf(firstDay(period.year, period.month + 1));
}

/** The months a button stands for, out of the ones there are. */
export function spanOf(
	name: SpanName,
	months: readonly { key: string }[],
	thisMonth: string,
): Span {
	const first = months[0]?.key ?? thisMonth;
	if (name === "This month") return { from: thisMonth, to: thisMonth };
	if (name === "All") return { from: first, to: months.at(-1)?.key ?? first };
	const january = monthKey(yearIn(thisMonth), 0);
	return { from: january > first ? january : first, to: thisMonth };
}

/** From and To never cross: moving one past the other takes it along. */
export const withFrom = ({ to }: Span, from: string): Span => ({
	from,
	to: from > to ? from : to,
});
export const withTo = ({ from }: Span, to: string): Span => ({
	from: to < from ? to : from,
	to,
});

export const isInSpan = (month: string, { from, to }: Span): boolean =>
	month >= from && month <= to;

/** "Dec 2026" */
export function monthLabel(key: string): string {
	const period = readPeriod(key);
	return period ? `${shortMonth(period.month)} ${period.year}` : key;
}
