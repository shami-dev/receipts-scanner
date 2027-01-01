import { useEffect } from "react";
import { type Location, useBlocker } from "react-router";
import { loadedPage } from "~/lib/prices/find-link";

interface UnsavedChangesGuard {
	open: boolean;
	onStay: () => void;
	onLeave: () => void;
	/**
	 * Where the blocked navigation was heading (path, query and hash), or
	 * `null` when nothing is blocked — for a page that can keep the edits and
	 * then go there itself.
	 */
	destination: string | null;
}

let dirtyForms = 0;

/** Whether leaving the site now would ask first. */
export const hasUnsavedChanges = (): boolean => dirtyForms > 0;

/** Looking up a price beside the editor leaves the draft where it is. */
const pageOf = ({ pathname, search }: Location): string =>
	loadedPage({ pathname, searchParams: new URLSearchParams(search) });

/**
 * Blocks in-app navigation away from a dirty draft — a nav `<Link>`, Back or
 * Forward — behind a confirm (render the result as `<UnsavedChangesDialog
 * {...guard} />`), and warns on tab close or reload with the browser's own
 * `beforeunload` prompt instead, the only guard possible there. iOS Safari
 * never shows that prompt; `useKeptDraft` is what brings the edits back after
 * a reload.
 *
 * Save and Discard need no special-casing to get past this: both submit to
 * the page's own URL, so the blocker's `pathname + search` comparison — not
 * `pathname` alone, since a `?edit`-only change must still block — already
 * sees no change and never fires for that submission. The action's eventual
 * redirect isn't a `navigate()` / `<Link>` / Back-Forward call either, so it
 * never reaches the blocker at all.
 */
export function useUnsavedChangesGuard(isDirty: boolean): UnsavedChangesGuard {
	const blocker = useBlocker(
		({ currentLocation, nextLocation }) =>
			isDirty && pageOf(currentLocation) !== pageOf(nextLocation),
	);

	// Only attached while dirty: an unconditional `beforeunload` listener would
	// opt every visit out of Firefox's back/forward cache.
	useEffect(() => {
		if (!isDirty) return;
		function handleBeforeUnload(e: BeforeUnloadEvent) {
			e.preventDefault();
		}
		window.addEventListener("beforeunload", handleBeforeUnload);
		dirtyForms += 1;
		return () => {
			window.removeEventListener("beforeunload", handleBeforeUnload);
			dirtyForms -= 1;
		};
	}, [isDirty]);

	return {
		open: blocker.state === "blocked",
		onStay: () => blocker.reset?.(),
		onLeave: () => blocker.proceed?.(),
		destination:
			blocker.state === "blocked"
				? blocker.location.pathname +
					blocker.location.search +
					blocker.location.hash
				: null,
	};
}
