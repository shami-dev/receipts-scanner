import { useDeferredValue, useMemo } from "react";
import type { Find } from "~/components/prices/use-find";
import { finderFor } from "~/lib/prices/find";
import { type FindView, findView } from "~/lib/prices/find-view";
import type { PriceBook } from "~/lib/prices/types";

/**
 * What the open search shows, or null while it is closed or has nothing to
 * look in yet. A slow phone draws the key first and the results after it.
 */
export function usePriceFinder(
	book: PriceBook | null,
	{ isOpen, text, item }: Find,
	isBeside: boolean,
): FindView | null {
	const typed = useDeferredValue(text);
	const finder = useMemo(
		() => (book && isOpen ? finderFor(book) : null),
		[book, isOpen],
	);
	return useMemo(
		() => finder && findView(finder, typed, item, isBeside),
		[finder, typed, item, isBeside],
	);
}
