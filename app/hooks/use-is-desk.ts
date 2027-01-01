import { useSyncExternalStore } from "react";

/** From here a list and what is open in it lie side by side (`desk`). */
const DESK = "(width >= 62.5rem)";

/** For an event or an effect, which run in the browser only. */
export const isDeskNow = (): boolean => matchMedia(DESK).matches;

function subscribe(onChange: () => void): () => void {
	const query = matchMedia(DESK);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

/**
 * Whether there is room for two columns, or null until the browser knows: the
 * server doesn't. For what differs in content. What only looks different is for
 * CSS, which is right from the start.
 */
export const useIsDesk = (): boolean | null =>
	useSyncExternalStore<boolean | null>(subscribe, isDeskNow, () => null);
