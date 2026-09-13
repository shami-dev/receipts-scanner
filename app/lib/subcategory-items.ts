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
	 * Echoed back from the request. One fetcher serves every row, so its `data`
	 * still holds the previous row's items for the render or two before the next
	 * `load` reports itself in flight; the caller matches this against the row it
	 * has open rather than showing one subcategory's products under another's
	 * name.
	 */
	subcategoryId: string;
	items: SubcategoryItem[];
}

export const SUBCATEGORY_ITEMS_PATH = "/resources/subcategory-items";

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
