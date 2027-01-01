/**
 * What the Receipts list shows: a month as one slip of paper a week, a year as
 * one with a row a month, and a search as one slip a month. No markup in here.
 *
 * Whole weeks come at once, so a slip always adds up to what it says, and the
 * month's own total is there from the start.
 */

import { FOOD_GROUP_COLOR, type FoodPicture } from "~/lib/foods";
import { formatAmount, formatCurrency } from "~/lib/format";
import {
	groupBy,
	receipts as receiptCount,
	share,
	sum,
} from "~/lib/insights/amounts";
import {
	dayMonth,
	dayOfMonth,
	latestMonth,
	MONTH_NAMES,
	monthKeyOf,
	monthOf,
	nearestPeriod,
	type Period,
	periodName,
	readPeriod,
	weekdayOf,
	yearOf,
	yearsOf,
} from "~/lib/insights/period";
import type { ShelfPrice } from "~/lib/insights/read-item";
import {
	groupOf,
	pictureOf,
	type Repeats,
	repeatsIn,
} from "~/lib/insights/scope";
import { barcode } from "~/lib/insights/slip";
import type { InsightItem, InsightReceipt } from "~/lib/insights/types";
import {
	CATEGORY_DISPLAY_NAMES,
	subcategoryById,
} from "~/lib/receipt-taxonomy";
import {
	type CategoryPick,
	categoryPicks,
	type ReceiptsSearch,
	receiptsMatcher,
	type SearchableItem,
	subcategoryName,
} from "~/lib/receipts-search";
import { normalizeStoreName } from "~/lib/store-name";

/* ---------- What goes in ---------- */

export interface ListedItem extends InsightItem {
	productTypeId: string;
	/** What it says about the price on the shelf, for the Prices page. */
	price: ShelfPrice;
}

export interface ListedReceipt extends InsightReceipt {
	/** The store as saved, which a search reads beside its chain. */
	storeName: string;
	storeAddress: string | null;
	items: ListedItem[];
}

export interface ListRequest {
	/** A month or year, or null for the one it opens on. */
	period: string | null;
	search: ReceiptsSearch | null;
	/** Only this store's, by the name the list shows. */
	store: string | null;
	/** How many more weeks (or months of a search) were asked for. */
	more: number;
	/** The receipt that is open, which is always among the ones shown. */
	openId: string | null;
	/** Opens on the last whole month, as the demo's own can be days old. */
	isDemo?: boolean;
}

/* ---------- What comes out ---------- */

/** Stripes, as wide as the money they stand for (`insights/slip.ts`). */
export interface Code {
	/** Of the longest one beside it, 0–1. */
	length: number;
	stripes: { width: number; color: string }[];
}

/** An item that a search found on a receipt. */
export interface Hit {
	picture: FoodPicture;
	name: string;
	price: string;
}

export interface Trip {
	id: string;
	store: string;
	/** Without the sign, as the slip's own total has it. */
	price: string;
	/** Every kind once first and the dearest first, as many as could fit. */
	pictures: FoodPicture[];
	itemCount: number;
	/** The same receipt saved a second time, which adds nothing up. */
	isRepeat: boolean;
	hits: Hit[];
	/** How many more it has than `hits`. */
	moreHits: number;
}

export interface TripDay {
	day: number;
	/** "28" */
	date: string;
	weekday: string;
	/** "28 Dec 2026", for those who don't see the slip's heading. */
	says: string;
	trips: Trip[];
}

export interface PaperSlip {
	key: string;
	title: string;
	total: string;
	/** None on a search's: what it found is beside the point of colours. */
	code: Code | null;
	days: TripDay[];
}

export interface MonthRow {
	period: string;
	name: string;
	receipts: string;
	total: string;
	code: Code;
}

export interface Tally {
	receipts: string;
	total: string;
}

export type ListView = {
	/** The latest receipt of these, for a page with room to open one beside. */
	first: string | null;
} & (
	| {
			kind: "month";
			period: string;
			tally: Tally;
			slips: PaperSlip[];
			next: NextSlip | null;
			prevPeriod: string | null;
			nextPeriod: string | null;
	  }
	| {
			kind: "year";
			period: string;
			tally: Tally;
			rows: MonthRow[];
			prevPeriod: string | null;
			nextPeriod: string | null;
	  }
	| { kind: "closed"; period: string; nearest: string }
	| {
			kind: "search";
			tally: Tally;
			slips: PaperSlip[];
			next: NextSlip | null;
			picks: CategoryPick[];
	  }
);

/** The one after the last shown: "14–20 December", "10 receipts". */
export interface NextSlip {
	title: string;
	receipts: string;
}

/** What to offer before anything is typed. */
export interface Ideas {
	stores: { name: string; count: number }[];
	products: { id: string; name: string; picture: FoodPicture; count: number }[];
}

/* ---------- Putting it together ---------- */

/** Slips are shown until there are this many receipts, more or less a screen. */
const ENOUGH = 8;
const ENOUGH_FOUND = 16;
/** A category can cover most of a big trip. */
const MAX_HITS = 5;
/** How many pictures the widest row has room for. */
export const MAX_PICTURES = 10;
/** The cheapest week still has a few stripes. */
const SHORTEST = 0.08;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** `receipts` oldest first, and null when there are none at all. */
export function buildReceiptsList(
	receipts: readonly ListedReceipt[],
	request: ListRequest,
	today: number,
): ListView | null {
	if (receipts.length === 0) return null;
	const repeats = repeatsIn(receipts);
	if (request.search || request.store !== null) {
		return searchView(receipts, request, repeats, today);
	}

	const months = monthsOf(receipts);
	const key = openingPeriod(receipts, months, request, today);
	const period = readPeriod(key);
	if (!period) return null;
	const here = receipts.filter(
		({ day }) => day >= period.from && day <= period.to,
	);
	if (here.length === 0) {
		return {
			kind: "closed",
			first: null,
			period: key,
			nearest: nearestPeriod(key, months),
		};
	}

	const keys = period.isYear ? yearsOf(months) : months;
	const at = keys.indexOf(key);
	const around = {
		first: here.at(-1)?.id ?? null,
		period: key,
		tally: tallyOf(here, repeats),
		prevPeriod: keys[at - 1] ?? null,
		nextPeriod: keys[at + 1] ?? null,
	};
	return period.isYear
		? { kind: "year", ...around, rows: monthRows(here, repeats) }
		: {
				kind: "month",
				...around,
				...shownSlips(weeksOf(here, period, repeats), request, ENOUGH),
			};
}

/** Every month with receipts, oldest first. */
export const monthsOf = (receipts: readonly InsightReceipt[]): string[] => [
	...new Set(receipts.map(({ day }) => monthKeyOf(day))),
];

/** The one asked for, else the open receipt's month, else the latest. */
function openingPeriod(
	receipts: readonly ListedReceipt[],
	months: readonly string[],
	{ period, openId, isDemo }: ListRequest,
	today: number,
): string {
	const asked = readPeriod(period);
	if (asked) return asked.key;
	const open = receipts.find(({ id }) => id === openId);
	if (open) return monthKeyOf(open.day);
	const wholeMonths = months.filter((month) => month < monthKeyOf(today));
	return (
		(isDemo && wholeMonths.at(-1)) || latestMonth(months, today) || months[0]
	);
}

/** A slip and the receipts on it, before they are drawn. */
interface Sheaf {
	title: string;
	receipts: ListedReceipt[];
	draw: () => PaperSlip;
}

/** As many slips as make a screen, and the ones asked for on top. */
function shownSlips(
	sheaves: readonly Sheaf[],
	{ more, openId }: ListRequest,
	enough: number,
): { slips: PaperSlip[]; next: NextSlip | null } {
	let shown = 0;
	for (let count = 0; shown < sheaves.length && count < enough; shown += 1) {
		count += sheaves[shown].receipts.length;
	}
	const open = sheaves.findIndex(({ receipts }) =>
		receipts.some(({ id }) => id === openId),
	);
	shown = Math.max(shown + more, open + 1);
	const next = sheaves.at(shown);
	return {
		slips: sheaves.slice(0, shown).map(({ draw }) => draw()),
		next: next
			? { title: next.title, receipts: receiptCount(next.receipts.length) }
			: null,
	};
}

/** Monday to Sunday, cut at the month's edges, and the latest first. */
function weeksOf(
	here: readonly ListedReceipt[],
	{ from, to }: Period,
	repeats: Repeats,
): Sheaf[] {
	const weeks = [
		...groupBy(here, ({ day }) => Math.max(from, day - weekdayOf(day))),
	].sort(([a], [b]) => b - a);
	const dearest = Math.max(...weeks.map(([, own]) => paid(own, repeats)));
	return weeks.map(([first, own]): Sheaf => {
		const last = Math.min(to, first + 6 - weekdayOf(first));
		const days =
			last > first
				? `${dayOfMonth(first)}–${dayOfMonth(last)}`
				: dayOfMonth(first);
		const title = `${days} ${MONTH_NAMES[monthOf(first)]}`;
		return {
			title,
			receipts: own,
			draw: () => ({
				key: String(first),
				title,
				total: formatCurrency(paid(own, repeats)),
				code: codeOf(own, repeats, dearest),
				days: daysOf(own, (receipt) =>
					tripOf(receipt, repeats.has(receipt.id)),
				),
			}),
		};
	});
}

/** The latest day first, and on one day the latest receipt. */
function daysOf(
	receipts: readonly ListedReceipt[],
	draw: (receipt: ListedReceipt) => Trip,
): TripDay[] {
	return [...groupBy([...receipts].reverse(), ({ day }) => day)].map(
		([day, own]) => ({
			day,
			date: String(dayOfMonth(day)),
			weekday: WEEKDAYS[weekdayOf(day)],
			says: `${dayMonth(day)} ${yearOf(day)}`,
			trips: own.map(draw),
		}),
	);
}

function tripOf(
	{ id, store, paidCents, items }: ListedReceipt,
	isRepeat: boolean,
	hits: readonly ListedItem[] = [],
): Trip {
	return {
		id,
		store,
		price: formatAmount(paidCents),
		pictures: picturesOf(items),
		itemCount: items.length,
		isRepeat,
		hits: hits.slice(0, MAX_HITS).map((item) => ({
			picture: pictureOf(item),
			name: item.name,
			price: formatAmount(item.cents),
		})),
		moreHits: Math.max(0, hits.length - MAX_HITS),
	};
}

function picturesOf(items: readonly ListedItem[]): FoodPicture[] {
	const all = [...items].sort((a, b) => b.cents - a.cents).map(pictureOf);
	const once = [...new Set(all)];
	const again = all.filter((picture, at) => all.indexOf(picture) !== at);
	return [...once, ...again].slice(0, MAX_PICTURES);
}

const paid = (receipts: readonly ListedReceipt[], repeats: Repeats): number =>
	sum(receipts, ({ id, paidCents }) => (repeats.has(id) ? 0 : paidCents));

/** Counted as the dashboard counts them: one saved twice is one. */
const tallyOf = (
	receipts: readonly ListedReceipt[],
	repeats: Repeats,
	cents = paid(receipts, repeats),
): Tally => ({
	receipts: receiptCount(receipts.filter(({ id }) => !repeats.has(id)).length),
	total: formatCurrency(cents),
});

function codeOf(
	receipts: readonly ListedReceipt[],
	repeats: Repeats,
	dearest: number,
): Code {
	const length = Math.min(
		1,
		Math.max(SHORTEST, share(paid(receipts, repeats), dearest)),
	);
	return {
		length,
		stripes: stripesOf(
			receipts.flatMap(({ items }) => items),
			length,
		),
	};
}

/** What was bought by food group, the one that cost most first. */
export function stripesOf(
	items: readonly ListedItem[],
	length: number,
): Code["stripes"] {
	const bought = items.filter(({ cents }) => cents > 0);
	const whole = sum(bought, ({ cents }) => cents);
	const groups = [...groupBy(bought, groupOf)]
		.map(([group, own]) => ({
			color: FOOD_GROUP_COLOR[group],
			cents: sum(own, ({ cents }) => cents),
		}))
		.sort((a, b) => b.cents - a.cents);
	return barcode(
		groups.map(({ color, cents }) => ({
			color,
			ink: share(cents, whole) * length,
		})),
	);
}

/** The year's months with receipts, the latest first. */
function monthRows(
	here: readonly ListedReceipt[],
	repeats: Repeats,
): MonthRow[] {
	const months = [...groupBy(here, ({ day }) => monthKeyOf(day))].reverse();
	const dearest = Math.max(...months.map(([, own]) => paid(own, repeats)));
	return months.map(([period, own]) => ({
		period,
		name: MONTH_NAMES[monthOf(own[0].day)],
		...tallyOf(own, repeats),
		code: codeOf(own, repeats, dearest),
	}));
}

/* ---------- Searching ---------- */

/** What the search reads of an item (`receipts-search.ts`). */
const searchable = (item: ListedItem): SearchableItem => ({
	rawName: item.printed,
	productTypeId: item.productTypeId,
	productTypeName: item.name,
	subcategoryId: item.subcategoryId,
	categoryId: subcategoryById(item.subcategoryId)?.category ?? "OTHER",
});

export interface Found {
	receipt: ListedReceipt;
	/** The places of the items found on it. None when its store was. */
	items: number[];
}

/** Whether what was asked for is a list of its own, whatever the period. */
export const isSearch = ({
	search,
	store,
}: Pick<ListRequest, "search" | "store">): boolean =>
	search !== null || store !== null;

/** What a search finds, in the order the receipts come in. */
export function findReceipts(
	receipts: readonly ListedReceipt[],
	{ search, store }: Pick<ListRequest, "search" | "store">,
): Found[] {
	const match = search && receiptsMatcher(search);
	const storeKey = store === null ? null : normalizeStoreName(store);
	return receipts.flatMap((receipt): Found[] => {
		if (storeKey !== null && normalizeStoreName(receipt.store) !== storeKey) {
			return [];
		}
		if (!match) return [{ receipt, items: [] }];
		const matches = receipt.items.map((item) =>
			match(receipt, searchable(item)),
		);
		const items = matches.flatMap(({ item }, at) => (item ? [at] : []));
		const isFound = items.length > 0 || matches.some((found) => found.store);
		return isFound ? [{ receipt, items }] : [];
	});
}

/**
 * One slip a month. Adds up the items found, and whole receipts as soon as one
 * was found by its store: that one has no items to count.
 */
function searchView(
	receipts: readonly ListedReceipt[],
	request: ListRequest,
	repeats: Repeats,
	today: number,
): ListView {
	const found = findReceipts(receipts, request);
	const byStore = found.some(({ items }) => items.length === 0);
	const itemsOf = new Map(
		found.map(({ receipt, items }) => [
			receipt.id,
			items.map((at) => receipt.items[at]),
		]),
	);
	const cents = (own: readonly ListedReceipt[]) =>
		byStore
			? paid(own, repeats)
			: sum(own, ({ id }) =>
					repeats.has(id)
						? 0
						: sum(itemsOf.get(id) ?? [], (item) => item.cents),
				);
	const all = found.map(({ receipt }) => receipt);
	const months = [...groupBy(all, ({ day }) => monthKeyOf(day))].reverse();
	const sheaves = months.map(([key, own]): Sheaf => {
		const title = periodName(key, today);
		return {
			title,
			receipts: own,
			draw: () => ({
				key,
				title,
				total: formatCurrency(cents(own)),
				code: null,
				days: daysOf(own, (receipt) =>
					tripOf(receipt, repeats.has(receipt.id), itemsOf.get(receipt.id)),
				),
			}),
		};
	});
	return {
		kind: "search",
		first: all.at(-1)?.id ?? null,
		tally: tallyOf(all, repeats, cents(all)),
		...shownSlips(sheaves, request, ENOUGH_FOUND),
		picks: request.search
			? categoryPicks(
					request.search,
					receipts.flatMap(({ items }) => items.map(searchable)),
				)
			: [],
	};
}

/** The stores gone to and the products bought most, by how many receipts. */
export function searchIdeas(receipts: readonly ListedReceipt[]): Ideas {
	const stores = new Map<string, number>();
	const products = new Map<string, { item: ListedItem; count: number }>();
	for (const { store, items } of receipts) {
		stores.set(store, (stores.get(store) ?? 0) + 1);
		const own = new Map(items.map((item) => [item.productTypeId, item]));
		for (const [id, item] of own) {
			products.set(id, { item, count: (products.get(id)?.count ?? 0) + 1 });
		}
	}
	return {
		stores: [...stores]
			.sort(([, a], [, b]) => b - a)
			.slice(0, 6)
			.map(([name, count]) => ({ name, count })),
		products: [...products]
			.sort(([, a], [, b]) => b.count - a.count)
			.slice(0, 8)
			.map(([id, { item, count }]) => ({
				id,
				name: item.name,
				picture: pictureOf(item),
				count,
			})),
	};
}

/** What the search box says for a search that was picked and not typed. */
export function searchLabel(
	receipts: readonly ListedReceipt[],
	{ search, store }: Pick<ListRequest, "search" | "store">,
): string | null {
	if (store !== null) {
		const key = normalizeStoreName(store);
		return (
			receipts.find((receipt) => normalizeStoreName(receipt.store) === key)
				?.store ?? store
		);
	}
	if (search?.productTypeId !== undefined) {
		const product = receipts
			.flatMap(({ items }) => items)
			.find(({ productTypeId }) => productTypeId === search.productTypeId);
		return product?.name ?? null;
	}
	return search?.categoryId
		? CATEGORY_DISPLAY_NAMES[search.categoryId]
		: subcategoryName(search?.subcategoryId);
}
