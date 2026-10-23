import { useEffect, useRef } from "react";
import { useLocation, useNavigation, useRevalidator } from "react-router";
import { RETURN_SETTLE_MS, shouldRefreshOnReturn } from "~/lib/app-shell";
import { evictLoaderCache } from "~/lib/loader-cache";

/**
 * Reloads the page's data when the tab comes back into view, at most once
 * every `RETURN_REFRESH_MS` since the last load. A receipt that arrived by
 * email while the app sat in the background then shows in the To review count
 * on return, without the user having to navigate first.
 *
 * The page's own client loader cache entry is dropped first: the layouts
 * always reach the server on a revalidation (the URL isn't changing, so
 * `servedFromLoaderCache` answers no), but `/receipts` and `/prices` would
 * otherwise answer from a copy under a minute old — a count of 4 beside a
 * list still showing 3.
 *
 * A failed reload swaps the page for the error screen, and a phone back from
 * the background can report `onLine` a moment before its connection works.
 * So the reload waits `RETURN_SETTLE_MS` and checks again, and is dropped if
 * the tab is hidden meanwhile. That narrows the risk rather than removing it.
 *
 * `/to-review` has its own refresh while an email is scanning; both can fire
 * on the same return. React Router keeps only the later reload, so the cost is
 * one cancelled request.
 */
export function useRefreshOnReturn(enabled: boolean) {
	const { revalidate } = useRevalidator();
	const { pathname, search } = useLocation();
	const navigation = useNavigation();
	const lastLoad = useRef(0);

	// Every finished navigation is a load, so the clock restarts there.
	useEffect(() => {
		if (navigation.state === "idle") lastLoad.current = Date.now();
	}, [navigation.state]);

	useEffect(() => {
		if (!enabled) return;
		let timer: number | undefined;
		const canRefresh = () =>
			shouldRefreshOnReturn({
				visible: document.visibilityState === "visible",
				online: navigator.onLine,
				sinceLastLoadMs: Date.now() - lastLoad.current,
			});
		const onVisibilityChange = () => {
			window.clearTimeout(timer);
			if (!canRefresh()) return;
			timer = window.setTimeout(() => {
				if (!canRefresh()) return;
				lastLoad.current = Date.now();
				evictLoaderCache(
					(url) => url.pathname === pathname && url.search === search,
				);
				revalidate();
			}, RETURN_SETTLE_MS);
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [enabled, pathname, search, revalidate]);
}
