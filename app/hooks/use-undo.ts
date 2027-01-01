import { useState } from "react";
import { useFetcher, useLocation } from "react-router";
import type { Undoable } from "~/lib/flash.server";
import type { action as undoDeletion } from "~/routes/receipts.undo";
import type { action as undoReviews } from "~/routes/to-review.undo";

/** What one Undo brings back; several reviews at once from To review's own. */
type Asked = Undoable | { reviews: readonly string[] };

/** Where an Undo is posted to. */
export const undoPath = (asked: Asked): string =>
	"receipt" in asked ? "/receipts/undo" : "/to-review/undo";

/**
 * Undo for receipts just saved or discarded, by their review tokens, and for
 * one just deleted. It goes through a fetcher, so a review begun in the meantime
 * doesn't stop it: what was changed there is kept in the tab (`useKeptDraft`)
 * and is still there when that receipt is opened again.
 */
export function useUndo() {
	const fetcher = useFetcher<typeof undoReviews | typeof undoDeletion>();
	const { pathname, search } = useLocation();
	const [asked, setAsked] = useState<Asked | null>(null);

	function undo(next: Asked) {
		setAsked(next);
		const form = new FormData();
		if ("receipt" in next) {
			form.set("receipt", next.receipt);
			// The list it goes back to stays as it is.
			if (pathname.startsWith("/receipts")) form.set("list", search);
		} else {
			const tokens = "reviews" in next ? next.reviews : [next.review];
			for (const token of tokens) form.append("token", token);
		}
		fetcher.submit(form, { method: "post", action: undoPath(next) });
	}

	return {
		undo,
		/** Set when the last one got no answer, or was turned away. */
		failed:
			asked !== null &&
			fetcher.state === "idle" &&
			fetcher.data !== undefined &&
			"failed" in fetcher.data
				? { tryAgain: () => undo(asked), dismiss: () => setAsked(null) }
				: null,
	};
}

export type Undo = ReturnType<typeof useUndo>;
