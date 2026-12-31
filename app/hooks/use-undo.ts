import { useState } from "react";
import { useFetcher } from "react-router";
import type { action } from "~/routes/to-review.undo";

/**
 * Undo for receipts just saved or discarded, by their review tokens. It goes
 * through a fetcher, so a review begun in the meantime doesn't stop it: what
 * was changed there is kept in the tab (`useKeptDraft`) and is still there when
 * that receipt is opened again.
 */
export function useUndo() {
	const fetcher = useFetcher<typeof action>();
	const [tokens, setTokens] = useState<readonly string[] | null>(null);

	function undo(next: readonly string[]) {
		setTokens(next);
		const form = new FormData();
		for (const token of next) form.append("token", token);
		fetcher.submit(form, { method: "post", action: "/to-review/undo" });
	}

	return {
		undo,
		/** Set when the last one got no answer, or was turned away. */
		failed:
			tokens !== null &&
			fetcher.state === "idle" &&
			fetcher.data !== undefined &&
			"failed" in fetcher.data
				? { tryAgain: () => undo(tokens), dismiss: () => setTokens(null) }
				: null,
	};
}

export type Undo = ReturnType<typeof useUndo>;
