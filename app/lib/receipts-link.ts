import { readReceiptsSearch } from "~/lib/receipts-search";

/**
 * Ceiling on `?pages=` — "Load more" re-reads every page up to N, so a
 * hand-edited `?pages=100000` must not turn into one enormous query (or an
 * `IN (…)` list past SQLite's bound-parameter limit for the items found).
 * 100 pages is 3,000 receipts in one period — far past anyone scrolling.
 */
export const MAX_RECEIPT_PAGES = 100;

/** `?pages=` → how many list pages `/receipts` shows; anything missing, malformed or out of range reads as the nearest valid count. */
export function parsePagesParam(raw: string | null): number {
	const pages = Number.parseInt(raw ?? "", 10);
	if (Number.isNaN(pages) || pages < 1) return 1;
	return Math.min(pages, MAX_RECEIPT_PAGES);
}

/**
 * `/receipts`'s current query with `patch` applied — `null` drops a param —
 * for the page's own links and forms (filter-chip `×`, "Load more", the
 * search box's other fields). Owns the rules every such change follows:
 *
 * - Any change except to `pages` itself starts the list back on page one,
 *   so a new filter never opens scrolled N pages deep into its results.
 * - Moving `range` off "custom" drops the custom `from`/`to` with it.
 */
export function withParams(
	searchParams: URLSearchParams,
	patch: Record<string, string | null>,
): URLSearchParams {
	const next = new URLSearchParams(searchParams);
	if (!("pages" in patch)) next.delete("pages");
	if (patch.range != null && patch.range !== "custom") {
		next.delete("from");
		next.delete("to");
	}
	for (const [key, value] of Object.entries(patch)) {
		if (value === null) next.delete(key);
		else next.set(key, value);
	}
	return next;
}

/**
 * The list's query as a receipt page carries it, so it can point out what was
 * searched for and lead back to the results. Empty with no search on: a
 * receipt opened from the plain list has nothing to carry.
 */
function carriedSearch(searchParams: URLSearchParams): string {
	if (readReceiptsSearch(searchParams) === null) return "";
	const carried = new URLSearchParams(searchParams);
	carried.delete("edit");
	return `?${carried}`;
}

/** A saved receipt's page, opened from the list or from the page itself. */
export function receiptHref(
	id: string,
	searchParams: URLSearchParams,
	{ edit = false }: { edit?: boolean } = {},
): string {
	const search = carriedSearch(searchParams);
	const path = `/receipts/${encodeURIComponent(id)}`;
	if (!edit) return `${path}${search}`;
	return search ? `${path}${search}&edit` : `${path}?edit`;
}

/** Back from a receipt to the list, or to the search it was opened from. */
export function backToReceiptsHref(searchParams: URLSearchParams): string {
	return `/receipts${carriedSearch(searchParams)}`;
}
