import { useCallback, useEffect, useLayoutEffect } from "react";
import { dropKeptDraft, keepDraft, readKeptDraft } from "~/lib/kept-draft";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { parseReceiptDraft } from "~/lib/receipt-draft-schema";

interface KeptDraftOptions {
	/** Names the receipt this form edits, unique across both editors. */
	id: string;
	/** The server data the form started from — see `~/lib/kept-draft`. */
	basis: string;
	draft: ReceiptDraft;
	isDirty: boolean;
	/** Puts kept edits into the form. Must be stable across renders. */
	onRestore: (draft: ReceiptDraft) => void;
	/** Off in the demo, which has nothing of the visitor's to keep. */
	enabled?: boolean;
}

/**
 * Keeps a receipt form's unsaved edits across a reload: every change is
 * written to this tab's storage while the form is dirty, and read back when
 * the page loads again.
 *
 * Not dropped on unmount, because a failed page load unmounts the form too, and
 * that is a moment the edits are worth having. Leaving on purpose is the one
 * exit that must drop them — call the returned function there. A save needs no
 * call: it changes the basis, or ends the review.
 */
export function useKeptDraft({
	id,
	basis,
	draft,
	isDirty,
	onRestore,
	enabled = true,
}: KeptDraftOptions): () => void {
	// After mount, not in the form's initial state: the server rendered the
	// form without the edits, and hydration has to match that. A layout effect,
	// so the unedited values aren't painted once more on the way.
	useLayoutEffect(() => {
		if (!enabled) return;
		const kept = readKeptDraft(id, basis, parseReceiptDraft);
		if (kept) onRestore(kept);
	}, [enabled, id, basis, onRestore]);

	useEffect(() => {
		if (!enabled) return;
		if (isDirty) keepDraft(id, basis, draft);
		else dropKeptDraft(id);
	}, [enabled, id, basis, draft, isDirty]);

	return useCallback(() => dropKeptDraft(id), [id]);
}
