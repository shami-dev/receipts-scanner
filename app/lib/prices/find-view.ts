import type { Finder, Hit, Ideas } from "~/lib/prices/find";
import type { PriceStore, Thing } from "~/lib/prices/types";

/** What the search shows. No markup in here. */
export type FindView =
	| { kind: "ideas"; ideas: Ideas }
	| { kind: "nothing"; near: Thing[] }
	| {
			kind: "found";
			/** The one whose answer is open. */
			picked: Hit | null;
			/** What is listed: beside the answer all of them, else what is left. */
			list: Hit[];
			/** There are this many, and the answer came of picking one. */
			backTo: number | null;
			count: number;
			unprinted: string;
			stores: PriceStore[];
	  };

/** Far more than anyone reads through, and few enough to draw at every key. */
export const MAX_LISTED = 40;

/**
 * One match is an answer at once, and so is the product whose name was typed in
 * full. Beside the list there is always one open: the first, until one is
 * picked.
 */
export function findView(
	{ find, ideas }: Finder,
	text: string,
	item: string | null,
	isBeside: boolean,
): FindView {
	if (text.trim() === "") return { kind: "ideas", ideas };
	const { hits, isExact, near, stores, unprinted } = find(text);
	if (hits.length === 0) return { kind: "nothing", near };

	const [first] = hits;
	const asked = hits.find(({ thing }) => thing.key === item);
	const isAlone = hits.length === 1 || isExact;
	const picked = asked ?? (isAlone || isBeside ? first : null);
	const isPicked = !isBeside && asked !== undefined && hits.length > 1;
	const list = isBeside
		? hits
		: isPicked
			? []
			: hits.filter((hit) => hit !== picked);
	return {
		kind: "found",
		picked,
		list: list.slice(0, MAX_LISTED),
		backTo: isPicked ? hits.length : null,
		count: hits.length,
		unprinted,
		stores,
	};
}
