import { useCallback, useEffect, useState } from "react";
import { withLoaderCache } from "~/lib/loader-cache";
import type { PriceBook } from "~/lib/prices/types";

const PRICES = "/resources/prices";

/**
 * A request of its own and not a fetcher's. That one loads the route's code
 * first, and without signal, as in many a store, the router answers by loading
 * the whole page again.
 */
const loadBook = (): Promise<PriceBook> =>
	withLoaderCache(new Request(new URL(PRICES, location.origin)), async () => {
		const response = await fetch(PRICES);
		const isAnswer =
			response.ok &&
			response.headers.get("content-type")?.includes("application/json");
		// Signed out, it is the login page.
		if (!isAnswer) throw new Error("There is no price book");
		// Our own endpoint, which returns a `PriceBook`.
		return (await response.json()) as PriceBook;
	});

/**
 * The price book on a page that doesn't come with it: loaded when the search
 * opens, and kept for the next time, when it is brought up to date.
 */
export function usePriceBook(isNeeded: boolean): {
	book: PriceBook | null;
	hasFailed: boolean;
	retry: () => void;
} {
	const [book, setBook] = useState<PriceBook | null>(null);
	const [hasFailed, setHasFailed] = useState(false);
	const load = useCallback(async () => {
		setHasFailed(false);
		try {
			setBook(await loadBook());
		} catch {
			setHasFailed(true);
		}
	}, []);
	useEffect(() => {
		if (isNeeded) load();
	}, [isNeeded, load]);
	return { book, hasFailed, retry: load };
}
