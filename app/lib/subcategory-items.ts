/**
 * The contract between the "By subcategory" panel's inline expansion and the
 * `resources/subcategory-items` endpoint that fills it.
 *
 * It lives here, rather than being inferred from the route module, so the
 * component can be typed against the response without importing a module that
 * pulls the database in on the client.
 */

/** One product type's spend ("Bananas") inside an expanded subcategory. */
export interface SubcategoryItem {
	id: string;
	name: string;
	totalCents: number;
	/** Receipt lines, not units — how many times it was bought in the period. */
	purchaseCount: number;
}

export interface SubcategoryItemsResponse {
	/**
	 * Echoed back from the request. Each row owns its own fetcher (see
	 * `SubcategoryListRow` in `subcategory-list.tsx`), so nothing on the client
	 * needs to match this against an open row any more — it's kept as part of
	 * the API contract, not for client-side disambiguation.
	 */
	subcategoryId: string;
	items: SubcategoryItem[];
}

export const SUBCATEGORY_ITEMS_PATH = "/resources/subcategory-items";

/**
 * Shapes a subcategory's raw product-spend rows into the ranked list both the
 * resource route and the dashboard loader's own SSR preload show — a product
 * with nothing spent (a receipt line reconciled to zero) drops out, and the
 * rest rank by spend, name breaking a tie.
 *
 * Takes anything structurally shaped like `SubcategoryItem` — including
 * `SpendingByProductRow` from `receipts.server.ts` — without importing that
 * server-only module here, which would pull the database into the client
 * bundle this file is shared with.
 */
export function rankSubcategoryItems(
	items: readonly SubcategoryItem[],
): SubcategoryItem[] {
	return [...items]
		.filter((item) => item.totalCents > 0)
		.sort(
			(a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name),
		);
}

/**
 * The period is passed as two instants rather than as the page's `?range=`,
 * so the endpoint does not have to re-resolve a preset (and cannot resolve it
 * to a different window than the one the panel is showing). Both are only ever
 * a window over the caller's own receipts — the query is scoped by user id
 * regardless — so a hand-edited pair reveals nothing.
 */
export function subcategoryItemsUrl(
	subcategoryId: string,
	fromIso: string,
	toIso: string,
): string {
	const params = new URLSearchParams({
		subcategoryId,
		from: fromIso,
		to: toIso,
	});
	return `${SUBCATEGORY_ITEMS_PATH}?${params}`;
}
