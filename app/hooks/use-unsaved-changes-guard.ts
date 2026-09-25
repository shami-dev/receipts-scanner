import { useEffect } from "react";
import { useBlocker } from "react-router";

interface UnsavedChangesGuard {
	open: boolean;
	onStay: () => void;
	onLeave: () => void;
}

/**
 * Blocks in-app navigation away from a dirty draft — a nav `<Link>`, Back or
 * Forward — behind a confirm (render the result as `<UnsavedChangesDialog
 * {...guard} />`), and warns on tab close or reload with the browser's own
 * `beforeunload` prompt instead, the only guard possible there.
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
			isDirty &&
			currentLocation.pathname + currentLocation.search !==
				nextLocation.pathname + nextLocation.search,
	);

	// Only attached while dirty: an unconditional `beforeunload` listener would
	// opt every visit out of Firefox's back/forward cache.
	useEffect(() => {
		if (!isDirty) return;
		function handleBeforeUnload(e: BeforeUnloadEvent) {
			e.preventDefault();
		}
		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => window.removeEventListener("beforeunload", handleBeforeUnload);
	}, [isDirty]);

	return {
		open: blocker.state === "blocked",
		onStay: () => blocker.reset?.(),
		onLeave: () => blocker.proceed?.(),
	};
}
