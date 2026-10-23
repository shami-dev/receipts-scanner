/**
 * Whether the user is mid-task here: the upload page, and the two receipt
 * editors (a review, and a saved receipt's `?edit` form). The app shell keeps
 * out of their way on these screens — no floating Upload button over the
 * editors' sticky save bar (or on the page it links to), and no background
 * refresh while a form is being filled in.
 */
export function isTaskScreen(pathname: string, search: string): boolean {
	if (pathname === "/upload" || pathname === "/to-review/receipt") return true;
	return (
		pathname.startsWith("/receipts/") && new URLSearchParams(search).has("edit")
	);
}

/**
 * The least time since the last load before a return to the tab reloads the
 * page — switching apps back and forth shouldn't reload it each time.
 */
export const RETURN_REFRESH_MS = 30_000;

/** How long a return waits, and checks again, before reloading. */
export const RETURN_SETTLE_MS = 1_500;

/**
 * Whether coming back to the tab should reload the page's data: only while it
 * is in view and online, and not within {@link RETURN_REFRESH_MS} of the last
 * load. Offline, the reload couldn't reach the server and would swap the page
 * for the error screen.
 */
export function shouldRefreshOnReturn({
	visible,
	online,
	sinceLastLoadMs,
}: {
	visible: boolean;
	online: boolean;
	sinceLastLoadMs: number;
}): boolean {
	return visible && online && sinceLastLoadMs >= RETURN_REFRESH_MS;
}

/**
 * The page path a loader is loading for. A client-side navigation fetches
 * `/to-review.data` (single fetch), and React Router hands loaders that
 * request as-is, so `new URL(request.url).pathname` alone only matches on a
 * full page load. The index page's data URL is `/_root.data`.
 */
export function pagePathname(requestUrl: string): string {
	const { pathname } = new URL(requestUrl);
	if (pathname === "/_root.data") return "/";
	return pathname.endsWith(".data")
		? pathname.slice(0, -".data".length)
		: pathname;
}
