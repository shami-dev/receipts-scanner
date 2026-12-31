import { describeCount, formatWholeCurrency } from "~/lib/format";
import type { InsightItem, Sheet, SheetRow } from "./types";

/** Adding up, counting and wording what was bought. */

export const sum = <T>(list: readonly T[], of: (entry: T) => number): number =>
	list.reduce((total, entry) => total + of(entry), 0);

/** In whole units, as cents and grams are. */
export function median(numbers: readonly number[]): number {
	if (numbers.length === 0) return 0;
	const sorted = [...numbers].sort((a, b) => a - b);
	const middle = sorted.length >> 1;
	return sorted.length % 2 === 1
		? sorted[middle]
		: Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** The entries under each key, in the order the keys first appear. */
export function groupBy<T, Key>(
	list: readonly T[],
	keyOf: (entry: T) => Key,
): Map<Key, T[]> {
	const groups = new Map<Key, T[]>();
	for (const entry of list) {
		const key = keyOf(entry);
		const group = groups.get(key);
		if (group) group.push(entry);
		else groups.set(key, [entry]);
	}
	return groups;
}

export const share = (part: number, whole: number): number =>
	whole > 0 ? Math.max(0, part / whole) : 0;

export const euros = (cents: number): string => formatWholeCurrency(cents);
export const packs = (count: number): string => describeCount(count, "pack");
export const trips = (count: number): string => describeCount(count, "trip");
export const items = (count: number): string => describeCount(count, "item");
export const receipts = (count: number): string =>
	describeCount(count, "receipt");

export const times = (count: number): string =>
	count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;

/** The parts there are, with a dot between them. */
export const dotted = (...parts: (string | undefined)[]): string =>
	parts.filter(Boolean).join(" · ");

export const lowerFirst = (text: string): string =>
	text.charAt(0).toLowerCase() + text.slice(1);

export const kilos = (grams: number): string =>
	`${(grams / 1000).toFixed(1)} kg`;

type Unit = "g" | "ml" | "piece";

/** "450 g", "1.2 kg", "1.5 L", "24" — as precise as a glance needs. */
export function amountText(value: number, unit: Unit): string {
	if (unit === "g") {
		return value < 995 ? `${Math.round(value / 10) * 10} g` : kilos(value);
	}
	if (unit === "ml") {
		const litres = value / 1000;
		return `${value < 20_000 ? litres.toFixed(1).replace(".0", "") : Math.round(litres)} L`;
	}
	return String(value);
}

/** "1.2 → 3.4 kg": the unit once when both have the same. */
export function changeText(before: number, after: number, unit: Unit): string {
	const [from, to] = [amountText(before, unit), amountText(after, unit)];
	const suffix = to.slice(to.indexOf(" "));
	return to.includes(" ") && from.endsWith(suffix)
		? `${from.slice(0, -suffix.length)} → ${to}`
		: `${from} → ${to}`;
}

/** An item with the receipt it is on. */
export interface Bought extends InsightItem {
	receiptId: string;
	day: number;
	store: string;
}

/**
 * How to count some lists of items so that they compare fairly: by what the
 * packs hold when every one of them says so in the same unit, by packs
 * otherwise. Sizes are all or nothing, as one that is missing would make its
 * side look small.
 */
export interface Measure {
	unit: Unit | "pack";
	of: (item: InsightItem) => number;
	/** What was added up, as a sheet explains it. */
	note: string;
}

export function measure(...lists: (readonly InsightItem[])[]): Measure {
	const units = new Set(
		lists.flatMap((list) => list.map((item) => item.amount?.unit)),
	);
	const [unit] = units;
	return units.size === 1 && unit !== undefined
		? {
				unit,
				of: (item) => item.amount?.value ?? 0,
				note: "Adds up the sizes on your receipts.",
			}
		: {
				unit: "pack",
				of: (item) => item.packs,
				note: "Counts packs, because some sizes are missing.",
			};
}

/** Two packs on one receipt are one time. */
export function oncePerTrip(list: readonly Bought[]): Bought[] {
	const seen = new Set<string>();
	return list.filter((item) => {
		const key = `${item.receiptId}|${item.name}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export const newestFirst = <T extends { day: number }>(
	list: readonly T[],
): T[] => [...list].sort((a, b) => b.day - a.day);

/** The size, unless the store already printed it in the name. */
export function sizeText(item: InsightItem): string {
	const plain = item.packs > 1 ? packs(item.packs) : "";
	if (item.amount === null) return plain;
	const { unit } = item.amount;
	const each = Math.round(item.amount.value / item.packs);
	if (namesSize(item.printed, each, unit)) return plain;
	const size =
		unit === "piece"
			? describeCount(each, "piece")
			: unit === "ml" && each < 1000
				? `${each} ml`
				: amountText(each, unit);
	return `${item.packs > 1 ? `${item.packs} × ` : ""}${size}`.replaceAll(
		" ",
		"\u00a0",
	);
}

function namesSize(printed: string, size: number, unit: Unit): boolean {
	const small = { g: "(?:G|GR)", ml: "ML", piece: "[\\p{L}]+" }[unit];
	const exact = new RegExp(`(?:^|\\D)${size} ?${small}\\b`, "iu");
	const inBigUnit = new RegExp(
		`(?:^|[^\\d.,])${String(size / 1000).replace(".", "[.,]")} ?(?:KG|LT?)\\b`,
		"iu",
	);
	return exact.test(printed) || (unit !== "piece" && inBigUnit.test(printed));
}

/** A sheet with one list. */
export const listSheet = (
	title: string,
	note: string,
	rows: SheetRow[],
): Sheet => ({ title, note, groups: [{ rows }] });
