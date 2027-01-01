import { readPeriod } from "~/lib/insights/period";
import type { ListRequest } from "~/lib/receipts-list";
import { readReceiptsSearch } from "~/lib/receipts-search";

/**
 * The addresses of `/receipts`. The whole state of the list is in its query, and
 * a receipt's own address carries it along (`/receipts/:id?q=milk`), so that one
 * reads the same opened beside the list, reloaded, or gone back to.
 */
const PATH = "/receipts";

/** What the list is asked for by, and nothing else that is in an address. */
const LIST_PARAMS = [
	"period",
	"q",
	"category",
	"subcategory",
	"productType",
	"chain",
	"more",
] as const;
type ListParam = (typeof LIST_PARAMS)[number];

/**
 * Ceiling on `?more=`, so a hand-edited one can't ask for a page without end.
 * Far more weeks than a month has, and months than anyone scrolls through.
 */
const MAX_MORE = 120;

/** The list a query asks for. Anything missing or misspelt is left out. */
export function readListRequest(
	params: URLSearchParams,
): Pick<ListRequest, "period" | "search" | "store" | "more"> {
	const more = Number.parseInt(params.get("more") ?? "", 10);
	return {
		period: readPeriod(params.get("period"))?.key ?? null,
		search: readReceiptsSearch(params),
		store: params.get("chain")?.trim() || null,
		more: more > 0 ? Math.min(more, MAX_MORE) : 0,
	};
}

/** `?…` with the parts of a query that are the list's, or nothing. */
function listQuery(
	params: URLSearchParams,
	patch: Partial<Record<ListParam, string>> = {},
): string {
	const query = new URLSearchParams();
	for (const name of LIST_PARAMS) {
		const value = patch[name] ?? params.get(name);
		if (value) query.set(name, value);
	}
	return query.size > 0 ? `?${query}` : "";
}

/** A receipt's page, over or beside the list it is opened from. */
export function receiptHref(
	id: string,
	params: URLSearchParams,
	{ edit = false }: { edit?: boolean } = {},
): string {
	const query = listQuery(params);
	const path = `${PATH}/${encodeURIComponent(id)}`;
	if (!edit) return `${path}${query}`;
	// With a value: the server reads a bare `edit` as `edit=`, and links made
	// from the address would then differ between it and the browser.
	return `${path}${query || "?"}${query && "&"}edit=1`;
}

/**
 * Back from a receipt to its list. `period` is the receipt's own month, for an
 * address that names none: that one shows the latest month.
 */
export function listHref(
	params: URLSearchParams,
	{ period }: { period?: string } = {},
): string {
	const { period: named, search, store } = readListRequest(params);
	const isNamed = named !== null || search !== null || store !== null;
	return `${PATH}${listQuery(params, isNamed ? {} : { period })}`;
}

/** The same page, whatever is open on it, with one more slip on the list. */
export const moreHref = (pathname: string, params: URLSearchParams): string =>
	`${pathname}${listQuery(params, { more: String(readListRequest(params).more + 1) })}`;

/**
 * A search, or none any more. It looks at every receipt, and keeps the period
 * only to go back to it.
 */
export function searchHref(
	params: URLSearchParams,
	search: Partial<Record<Exclude<ListParam, "period" | "more">, string>> = {},
): string {
	const period = params.get("period");
	return `${PATH}${listQuery(new URLSearchParams(period ? { period } : {}), search)}`;
}

/** A month or year of the list, for the parts it shares with the dashboard. */
export const receiptsPeriodHref = (period: string): string =>
	`${PATH}?${new URLSearchParams({ period })}`;

/** Whether two addresses show the same list, whatever is open beside it. */
export const isSameList = (a: URL, b: URL): boolean =>
	listQuery(a.searchParams) === listQuery(b.searchParams);

/** The receipt an address has open, or null for the list alone. */
export const openReceiptId = (pathname: string): string | null =>
	/^\/receipts\/([^/]+)$/.exec(pathname)?.[1] ?? null;
