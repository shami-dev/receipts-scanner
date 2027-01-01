/**
 * The price search in the address, on Prices and on Receipts alike: open
 * whenever there is a `q`, empty or not, with `item` for a result that was
 * picked. So a reload, a shared link and the phone's back gesture all work.
 *
 * It is worked out in the browser. No loader reads these, and a page with them
 * is the same page to the server as without.
 */
const TEXT = "q";
const ITEM = "item";

export interface FindRequest {
	text: string;
	/** A `Thing`'s key. */
	item: string | null;
}

/** Null while the search is closed. */
export function readFind(params: URLSearchParams): FindRequest | null {
	const text = params.get(TEXT);
	return text === null ? null : { text, item: params.get(ITEM) || null };
}

/** `?…` with the search in it, or without when it closes. */
export function findSearch(
	params: URLSearchParams,
	find: FindRequest | null,
): string {
	const query = new URLSearchParams(params);
	query.delete(TEXT);
	query.delete(ITEM);
	if (find) {
		query.set(TEXT, find.text);
		if (find.item) query.set(ITEM, find.item);
	}
	return query.size > 0 ? `?${query}` : "";
}

const hasFinder = (pathname: string): boolean =>
	pathname === "/prices" ||
	pathname === "/receipts" ||
	pathname.startsWith("/receipts/");

/** Whether the search is open. On a phone it then has the screen to itself. */
export const isFinding = (pathname: string, search: string): boolean =>
	hasFinder(pathname) && new URLSearchParams(search).has(TEXT);

/** The page an address loads, whatever is searched for on it. */
export const loadedPage = ({
	pathname,
	searchParams,
}: Pick<URL, "pathname" | "searchParams">): string =>
	`${pathname}${findSearch(searchParams, null)}`;

/**
 * Whether a navigation only opens, closes or changes the search, or a sheet
 * over the page: nothing to ask the server for. A page left without signal in
 * a store then still goes back to what it showed.
 */
export function onlyFindChanges({
	currentUrl,
	nextUrl,
	formMethod,
}: {
	currentUrl: URL;
	nextUrl: URL;
	formMethod?: string;
}): boolean {
	return (
		formMethod === undefined &&
		hasFinder(nextUrl.pathname) &&
		currentUrl.search !== nextUrl.search &&
		loadedPage(currentUrl) === loadedPage(nextUrl)
	);
}
