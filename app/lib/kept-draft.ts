import type { ReceiptDraft } from "~/lib/receipt-draft";

/**
 * A receipt form's unsaved edits, kept in this tab so a reload brings them
 * back.
 *
 * The `beforeunload` prompt can't cover this: iOS Safari never shows it, and
 * iOS also reloads a background tab on its own to free memory. `sessionStorage`
 * because it survives exactly that and nothing more — closing the tab ends it.
 *
 * Each entry records its `basis`, the server data the edits were made on. If
 * that has changed by the time the page reloads — the save went through after
 * all, or the receipt was edited elsewhere — the edits are dropped rather than
 * put back over the newer version.
 */

const PREFIX = "receipt-draft:";

/** The id a saved receipt's edits are kept under. */
export function savedDraftId(receiptId: string): string {
	return `saved:${receiptId}`;
}

/** Runs `work`, or gives up quietly: storage may be full or switched off. */
function attempt<T>(work: () => T): T | null {
	try {
		return work();
	} catch (error) {
		console.warn("Couldn't use this browser's storage for a draft", error);
		return null;
	}
}

export function keepDraft(
	id: string,
	basis: string,
	draft: ReceiptDraft,
): void {
	attempt(() =>
		sessionStorage.setItem(PREFIX + id, JSON.stringify({ basis, draft })),
	);
}

/**
 * The edits kept for `id`, or null when there are none that still apply.
 * `parse` checks them like any other input, as a deploy since may have changed
 * their shape. Passed in because the root route imports this module, and the
 * schema would otherwise load on every page.
 */
export function readKeptDraft(
	id: string,
	basis: string,
	parse: (value: unknown) => ReceiptDraft | null,
): ReceiptDraft | null {
	return attempt(() => {
		const json = sessionStorage.getItem(PREFIX + id);
		if (json === null) return null;
		const kept: unknown = JSON.parse(json);
		if (typeof kept !== "object" || kept === null) return null;
		if (!("basis" in kept) || kept.basis !== basis) return null;
		return "draft" in kept ? parse(kept.draft) : null;
	});
}

export function dropKeptDraft(id: string): void {
	attempt(() => sessionStorage.removeItem(PREFIX + id));
}

/** Sign-out: nothing of this account's stays behind in the tab. */
export function dropAllKeptDrafts(): void {
	attempt(() => {
		const store = sessionStorage;
		const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
		for (const key of keys) {
			if (key?.startsWith(PREFIX)) store.removeItem(key);
		}
	});
}
