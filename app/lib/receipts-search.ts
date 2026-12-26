/**
 * The search on `/receipts`: which items, and so which receipts, a query and
 * its category filters find.
 *
 * One set of rules for both ends of it. The list asks it which receipts to
 * show, and the receipt page asks it again which items to point out, so the
 * link between the two only has to carry the search itself.
 *
 * Matching runs in JS over one account's items. SQLite can't fold accents or
 * tell a store's chain (`chainOf`), and a household's items are a small set.
 */

import { monthKeyOf } from "~/lib/date-range";
import { singularForms } from "~/lib/product-type-match";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	type CategoryId,
	isValidCategoryId,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import { chainOf } from "~/lib/store-chain";

export interface ReceiptsSearch {
	/** The typed text, as words. Empty for a filter on its own. */
	words: string[];
	categoryId?: CategoryId;
	subcategoryId?: string;
	productTypeId?: string;
}

/** What the search reads of a receipt's store. */
export interface SearchableStore {
	storeName: string;
	storeAddress: string | null;
}

/** What the search reads of an item. */
export interface SearchableItem {
	rawName: string;
	productTypeId: string;
	productTypeName: string;
	subcategoryId: string;
	categoryId: string;
}

/** Lowercase, unaccented words, with punctuation read as a space. */
function wordsOf(text: string): string[] {
	return text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((word) => word !== "");
}

/**
 * The words a name can be found by. `COCA-COLA` and `WELL'S` are read both as
 * two words and as one, so either way of typing them works.
 */
function nameWords(name: string): string[] {
	return [
		...new Set([...wordsOf(name), ...wordsOf(name.replace(/['’´.-]/g, ""))]),
	];
}

/**
 * Whether a typed word finds a word of a name: the start of it, or its
 * singular or plural. Not any part of it: "tea" would find steak, and "chá"
 * every receipt from Auchan.
 */
function findsWord(typed: string, word: string): boolean {
	return (
		word.startsWith(typed) ||
		singularForms(typed).includes(word) ||
		singularForms(word).includes(typed)
	);
}

/** Those of `words` that a name doesn't have. */
function missingFrom(name: string, words: readonly string[]): string[] {
	const has = nameWords(name);
	return words.filter((typed) => !has.some((word) => findsWord(typed, word)));
}

const storeText = ({ storeName, storeAddress }: SearchableStore) =>
	`${chainOf(storeName, storeAddress)} ${storeName}`;

const itemText = ({ rawName, productTypeName }: SearchableItem) =>
	`${productTypeName} ${rawName}`;

/** Every subcategory by its id, for a `?subcategory=` and its name. */
const SUBCATEGORIES = new Map(
	CATEGORY_IDS.flatMap((categoryId) =>
		SUBCATEGORIES_BY_CATEGORY[categoryId].map(
			(name) => [subcategoryIdFor(categoryId, name), name] as const,
		),
	),
);

/** A subcategory's name, or `null` for an id that isn't on the list. */
export function subcategoryName(id: string | undefined): string | null {
	return (id !== undefined && SUBCATEGORIES.get(id)) || null;
}

/**
 * The search a `/receipts` query string holds, or `null` when it holds none.
 * A category that doesn't exist is left out, as if it weren't there.
 */
export function readReceiptsSearch(
	params: URLSearchParams,
): ReceiptsSearch | null {
	const category = params.get("category");
	const subcategory = params.get("subcategory") ?? undefined;
	const search: ReceiptsSearch = {
		words: wordsOf(params.get("q") ?? ""),
		categoryId: isValidCategoryId(category) ? category : undefined,
		subcategoryId:
			subcategoryName(subcategory) === null ? undefined : subcategory,
		productTypeId: params.get("productType") || undefined,
	};
	return search.words.length > 0 || hasItemFilter(search) ? search : null;
}

/** Whether the search is held to one category, subcategory or product type. */
export function hasItemFilter(search: ReceiptsSearch): boolean {
	return (
		search.categoryId !== undefined ||
		search.subcategoryId !== undefined ||
		search.productTypeId !== undefined
	);
}

function passesFilters(item: SearchableItem, search: ReceiptsSearch): boolean {
	return (
		(search.categoryId === undefined ||
			item.categoryId === search.categoryId) &&
		(search.subcategoryId === undefined ||
			item.subcategoryId === search.subcategoryId) &&
		(search.productTypeId === undefined ||
			item.productTypeId === search.productTypeId)
	);
}

/** How a search meets one item, given the store it was bought in. */
export interface SearchMatch {
	/** The item itself is what was searched for. */
	item: boolean;
	/** The store alone is, so the whole receipt is, whatever is on it. */
	store: boolean;
}

/**
 * The matcher for one search. Every typed word has to be found, in the store
 * or in the item, so "milk continente" is milk bought at Continente.
 *
 * Words the store's name already answers in full are a search for the store:
 * "continente" finds its receipts, and not each item on them. An item that has
 * all the words itself still counts, and so does any item once a category
 * narrows the search, as the items are then what is being looked for.
 *
 * Remembers what it has worked out for a name: a year of receipts is a few
 * stores and the same products over and over.
 */
export function receiptsMatcher(
	search: ReceiptsSearch,
): (store: SearchableStore, item: SearchableItem) => SearchMatch {
	const remembered = new Map<string, string[]>();
	const missing = (name: string) => {
		const known = remembered.get(name);
		if (known) return known;
		const words = missingFrom(name, search.words);
		remembered.set(name, words);
		return words;
	};
	const filtered = hasItemFilter(search);

	return (store, item) => {
		const notInStore = missing(storeText(store));
		const storeHasAll = search.words.length > 0 && notInStore.length === 0;
		const wanted = storeHasAll && !filtered ? search.words : notInStore;
		const notInItem = missing(itemText(item));
		return {
			item:
				passesFilters(item, search) &&
				wanted.every((word) => !notInItem.includes(word)),
			store: storeHasAll && !filtered,
		};
	};
}

/** An item with what the list needs of its receipt. */
export type SearchRow = SearchableItem &
	SearchableStore & {
		itemId: string;
		totalPriceCents: number;
		receiptId: string;
		transactionDate: Date;
		totalPaidCents: number;
	};

/** One month's header: how many were found in it, and what they came to. */
export interface MonthTotal {
	/** `YYYY-MM`, see `monthKeyOf`. */
	monthKey: string;
	count: number;
	totalCents: number;
}

export interface SearchResults {
	/** Every receipt found, in the order the rows came in. */
	receiptIds: string[];
	/** The items found on each, as printed. None for one found by its store. */
	itemIds: Map<string, string[]>;
	itemCount: number;
	/**
	 * What the totals below add up. Receipts as soon as one was found by its
	 * store, since it has no items to count; otherwise the items, as the rest
	 * of what those receipts came to is beside the point.
	 */
	counts: "items" | "receipts";
	totalCents: number;
	/** In the order the rows came in. */
	months: MonthTotal[];
}

/** Goes through `rows` for everything the search finds. */
export function searchReceipts(
	rows: readonly SearchRow[],
	search: ReceiptsSearch,
): SearchResults {
	const match = receiptsMatcher(search);
	const itemIds = new Map<string, string[]>();
	const foundReceipts = new Map<string, SearchRow>();
	const foundItems: SearchRow[] = [];
	let foundByStore = false;
	for (const row of rows) {
		const found = match(row, row);
		if (!found.item && !found.store) continue;
		foundReceipts.set(row.receiptId, row);
		if (found.store) foundByStore = true;
		if (!found.item) continue;
		foundItems.push(row);
		const ids = itemIds.get(row.receiptId) ?? [];
		ids.push(row.itemId);
		itemIds.set(row.receiptId, ids);
	}

	const counted = foundByStore ? [...foundReceipts.values()] : foundItems;
	const months = new Map<string, MonthTotal>();
	let totalCents = 0;
	for (const row of counted) {
		const cents = foundByStore ? row.totalPaidCents : row.totalPriceCents;
		const monthKey = monthKeyOf(row.transactionDate);
		const month = months.get(monthKey) ?? { monthKey, count: 0, totalCents: 0 };
		month.count += 1;
		month.totalCents += cents;
		months.set(monthKey, month);
		totalCents += cents;
	}
	return {
		receiptIds: [...foundReceipts.keys()],
		itemIds,
		itemCount: foundItems.length,
		counts: foundByStore ? "receipts" : "items",
		totalCents,
		months: [...months.values()],
	};
}

/** A category or subcategory the typed text names, offered as a filter. */
export interface CategoryPick {
	kind: "category" | "subcategory";
	id: string;
	name: string;
}

/** Enough for "fruit", few enough for one or two rows on a phone. */
const MAX_PICKS = 6;

/** One letter starts a name in half the list. */
const MIN_PICK_LENGTH = 2;

/**
 * The categories, then subcategories, whose name has every typed word, out of
 * those with something bought in them. Offered rather than searched: "cream"
 * is in "Milk & Cream", and would bring back every carton of milk.
 */
export function categoryPicks(
	search: ReceiptsSearch,
	bought: readonly Pick<SearchableItem, "categoryId" | "subcategoryId">[],
): CategoryPick[] {
	const { words } = search;
	if (hasItemFilter(search) || words.join("").length < MIN_PICK_LENGTH)
		return [];
	const named = (name: string) => missingFrom(name, words).length === 0;
	const categoryIds = new Set(bought.map((item) => item.categoryId));
	const subcategoryIds = new Set(bought.map((item) => item.subcategoryId));
	return [
		...CATEGORY_IDS.filter((id) => categoryIds.has(id)).map((id) => ({
			kind: "category" as const,
			id,
			name: CATEGORY_DISPLAY_NAMES[id],
		})),
		...[...SUBCATEGORIES]
			.filter(([id]) => subcategoryIds.has(id))
			.map(([id, name]) => ({ kind: "subcategory" as const, id, name })),
	]
		.filter((pick) => named(pick.name))
		.slice(0, MAX_PICKS);
}
