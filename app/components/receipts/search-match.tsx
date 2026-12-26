import { useEffect } from "react";

/**
 * How a receipt points out the items a search on `/receipts` found: a tint
 * and a bar down the left edge, so it doesn't rest on colour alone. For the
 * item's `<li>`, together with `data-search-match`.
 */
export const SEARCH_MATCH =
	"bg-primary/10 shadow-[inset_0.25rem_0_0_var(--color-primary)]";

/** The same, for a screen reader. Goes first in the item. */
export function SearchMatchLabel() {
	return <span className="sr-only">Matches your search. </span>;
}

/** The `id` of an item's row in the editor, for a link straight to it. */
export function itemRowId(index: number): string {
	return `item-${index}`;
}

/**
 * Brings the first item found into view when the receipt, or its editor,
 * opens: on a phone the photo alone fills the screen above the items. An item
 * the address names (`itemRowId`) goes first. Only on opening, so it never
 * moves the page under someone already reading it.
 */
export function useScrollToSearchMatch(): void {
	useEffect(() => {
		// A frame later, once the named item has opened: near the end of the
		// page there is nothing to scroll into until then.
		const frame = requestAnimationFrame(() => {
			const named = document.getElementById(window.location.hash.slice(1));
			const match = named ?? document.querySelector("[data-search-match]");
			match?.scrollIntoView({ block: "start" });
		});
		return () => cancelAnimationFrame(frame);
	}, []);
}
