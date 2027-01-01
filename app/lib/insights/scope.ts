import {
	type FoodGroup,
	foodGroupOf,
	foodPicture,
	isEveryday,
} from "~/lib/foods";
import { formatCurrency } from "~/lib/format";
import {
	type Bought,
	dotted,
	euros,
	groupBy,
	items as itemCount,
	newestFirst,
	oncePerTrip,
	receipts as receiptCount,
	sizeText,
	sum,
	times,
} from "./amounts";
import {
	dayMonth,
	firstDay,
	MONTH_NAMES,
	monthKey,
	monthKeyOf,
	monthOf,
	type Period,
	yearOf,
} from "./period";
import type {
	InsightItem,
	InsightReceipt,
	SheetGroup,
	SheetRow,
} from "./types";

/**
 * One period and everything known by its end, which is all that its cards may
 * use: May reads next year the way it did in May.
 */

export type Trip = InsightReceipt;

export interface Scope extends Period {
	/** The period in words: "December", "2026". */
	name: string;
	today: number;
	/** Every month with receipts, whenever it was. */
	months: string[];
	/** The period's receipts, and those from before it, oldest first. */
	here: Trip[];
	before: Trip[];
	/** Every line of the period's receipts, for adding up the money. */
	lines: Bought[];
	/**
	 * What was bought, without what was taken back: the period's, the earlier
	 * ones, and both.
	 */
	items: Bought[];
	past: Bought[];
	all: Bought[];
	/** The day the period's receipts are known up to. */
	until: number;
	/** It is still going on. */
	isCurrent: boolean;
	/** So much is still to come that it only compares with the same days of others. */
	isRunning: boolean;
	/** The same days of last year, when that year has enough to compare with. */
	lastYear: Bought[] | null;
	paidCents: number;
}

export const paid = (trips: readonly Trip[]): number =>
	sum(trips, (trip) => trip.paidCents);

export const groupOf = (
	item: Pick<InsightItem, "isFood" | "subcategoryId">,
): FoodGroup => (item.isFood ? foodGroupOf(item.subcategoryId) : "household");

/** Food the app recognised. Anything else counts as money only. */
export const isKnownFood = (item: InsightItem): boolean => {
	const group = groupOf(item);
	return group !== "household" && group !== "other";
};

/** Food that says something about its buyer, unlike milk and onions. */
export const isTelling = (item: InsightItem): boolean =>
	isKnownFood(item) && !isEveryday(item.name);

export const pictureOf = (item: InsightItem) =>
	foodPicture(item.name, groupOf(item));

/**
 * The second scans: two people scanning one receipt, or one person twice,
 * bought it once. Two of the same coffee on one day are told apart by their
 * printed times. Of two alike, the earlier one in `receipts` counts: each copy's
 * id leads to that one's.
 */
export type Repeats = ReadonlyMap<string, string>;

export function repeatsIn(receipts: readonly InsightReceipt[]): Repeats {
	const seen = new Map<string, string>();
	const repeats = new Map<string, string>();
	for (const { id, at, store, paidCents, items } of receipts) {
		const lines = items.map(({ printed, cents }) => `${printed}:${cents}`);
		const key = [at, store, paidCents, ...lines.sort()].join("|");
		const original = seen.get(key);
		if (original === undefined) seen.set(key, id);
		else repeats.set(id, original);
	}
	return repeats;
}

function withoutRepeats(receipts: readonly InsightReceipt[]): InsightReceipt[] {
	const repeats = repeatsIn(receipts);
	return receipts.filter(({ id }) => !repeats.has(id));
}

export function readScope(
	receipts: readonly InsightReceipt[],
	period: Period,
	today: number,
): Scope {
	const all = withoutRepeats([...receipts].sort((a, b) => a.day - b.day));
	const here = all.filter(({ day }) => day >= period.from && day <= period.to);
	const before = all.filter(({ day }) => day < period.from);
	const bought = (trips: Trip[]): Bought[] =>
		trips.flatMap(({ id, day, store, items }) =>
			items.map((item) => ({ ...item, receiptId: id, day, store })),
		);
	const isKept = ({ cents }: Bought) => cents >= 0;
	const lines = bought(here);
	const items = lines.filter(isKept);
	const past = bought(before).filter(isKept);
	const isCurrent = today >= period.from && today <= period.to;
	const until = isCurrent ? (here.at(-1)?.day ?? today) : period.to;

	const start = firstDay(period.year - 1, 0);
	const sameDays = period.isYear
		? past.filter(
				({ day }) => day >= start && day <= start + until - period.from,
			)
		: [];
	const monthsThen = new Set(sameDays.map(({ day }) => monthOf(day)));

	return {
		...period,
		name: period.isYear ? period.key : MONTH_NAMES[period.month],
		today,
		months: [...new Set(all.map(({ day }) => monthKeyOf(day)))],
		here,
		before,
		lines,
		items,
		past,
		all: past.concat(items),
		until,
		isCurrent,
		isRunning: isCurrent && until < period.to - 3,
		lastYear: monthsThen.size > 9 ? sameDays : null,
		paidCents: paid(here),
	};
}

/* ---------- The rows behind a card ---------- */

/** "29 Dec", with its year once the list reaches into another one. */
const dayInScope = (scope: Scope, day: number): string =>
	scope.isYear || yearOf(day) !== scope.year
		? `${dayMonth(day)} ${yearOf(day)}`
		: dayMonth(day);

/** Each time one product was bought. */
export const purchaseRows = (
	scope: Scope,
	list: readonly Bought[],
): SheetRow[] =>
	newestFirst(list).map((item) => ({
		name: dayInScope(scope, item.day),
		detail: dotted(item.printed, sizeText(item)),
		value: formatCurrency(item.cents),
		receiptId: item.receiptId,
	}));

/** Items of any kind, each with its picture. */
export const itemRows = (list: readonly Bought[]): SheetRow[] =>
	newestFirst(list).map((item) => ({
		picture: pictureOf(item),
		name: item.name,
		detail: dotted(dayMonth(item.day), sizeText(item)),
		value: formatCurrency(item.cents),
		receiptId: item.receiptId,
	}));

/** One row a product, most bought first. */
export const productRows = (list: readonly Bought[]): SheetRow[] =>
	[...groupBy(list, ({ name }) => name)]
		.map(([name, own]) => ({ name, own, count: oncePerTrip(own).length }))
		.sort((a, b) => b.count - a.count)
		.map(({ name, own, count }) => ({
			picture: pictureOf(own[0]),
			name,
			detail: times(count),
			value: euros(sum(own, ({ cents }) => cents)),
		}));

/** A month's items one by one, and a year's by product. */
export const boughtRows = (
	scope: Scope,
	list: readonly Bought[],
): SheetRow[] => (scope.isYear ? productRows(list) : itemRows(list));

export const tripRows = (
	list: readonly Trip[],
	{ withStore = true } = {},
): SheetRow[] =>
	newestFirst(list).map((trip) => ({
		name: dayMonth(trip.day),
		detail: dotted(withStore ? trip.store : "", itemCount(trip.items.length)),
		value: formatCurrency(trip.paidCents),
		receiptId: trip.id,
	}));

/** The year's months with receipts, latest first; each opens that month. */
export const monthRows = (
	{ year, here }: Scope,
	value: (trips: Trip[]) => string,
): SheetRow[] =>
	[...groupBy(here, ({ day }) => monthOf(day))].reverse().map(
		([month, trips]): SheetRow => ({
			name: MONTH_NAMES[month],
			detail: receiptCount(trips.length),
			value: value(trips),
			period: monthKey(year, month),
		}),
	);

/** Leaves out the groups with nothing in them. */
export const filled = (groups: SheetGroup[]): SheetGroup[] =>
	groups.filter(({ rows }) => rows.length > 0);
