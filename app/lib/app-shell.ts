/**
 * Whether the screen has a bar of its own at the bottom, in place of the
 * phone's menu bar: the two receipt editors (a review, and a saved receipt's
 * `?edit` form), with Save.
 */
export function hasOwnBar(pathname: string, search: string): boolean {
	if (pathname === "/to-review/receipt") return true;
	return (
		pathname.startsWith("/receipts/") && new URLSearchParams(search).has("edit")
	);
}

/**
 * Whether the screen has a bar of its own at the top on a phone, in place of
 * the app's header: an open receipt, in review or saved, with its way back to
 * the list.
 */
export function hasOwnHeader(pathname: string): boolean {
	return pathname === "/to-review/receipt" || pathname.startsWith("/receipts/");
}

/**
 * Whether the user is mid-task here: the upload page, and the two receipt
 * editors. The app keeps out of their way on these screens: no email notice,
 * no background refresh while a form is being filled in, and Add receipts in
 * outline, since the screen has its own button to press.
 */
export function isTaskScreen(pathname: string, search: string): boolean {
	return pathname === "/upload" || hasOwnBar(pathname, search);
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
 * Whether a move to another page is made without a connection. What is around
 * the page then stays as it is: asking for it again could only fail, and take
 * the menu away along with the page.
 */
export function movesOffline({
	online,
	formMethod,
}: {
	online: boolean;
	formMethod?: string;
}): boolean {
	return !online && formMethod === undefined;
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

/** The parts of React Router's `useNavigation()` that {@link pageChangeTarget} reads. */
type NavigationLike =
	| { state: "idle" }
	| {
			state: "loading" | "submitting";
			location: { pathname: string };
			formMethod?: string;
	  };

/**
 * Where a navigation is going, when it is going to a different page — the
 * app's one loading rule (see `components/page-loading-bar.tsx`):
 *
 * - A move to another page shows the loading bar and a faint mark on the
 *   link it's going to.
 * - A reload of the same page (a new period, a search, Load more) keeps that
 *   page's own in-place state instead, like the dashboard dimming its panels.
 * - A form submission keeps its button busy, including through the redirect
 *   that ends it, so it shows no bar either.
 *
 * `null` for everything that isn't a move to another page. Same pathname means
 * same page, whatever the search says.
 */
export function pageChangeTarget(
	navigation: NavigationLike,
	currentPathname: string,
): string | null {
	if (navigation.state !== "loading") return null;
	if (navigation.formMethod !== undefined && navigation.formMethod !== "GET") {
		return null;
	}
	const { pathname } = navigation.location;
	return pathname === currentPathname ? null : pathname;
}

/**
 * Whether only the `#…` changes: a sheet opening or closing over the page
 * (`components/dashboard/sheet-link.tsx`). There is nothing new to load for
 * it, but React Router reloads everything when a `#…` goes away.
 */
export function onlyHashChanges({
	currentUrl,
	nextUrl,
	formMethod,
}: {
	currentUrl: URL;
	nextUrl: URL;
	formMethod?: string;
}): boolean {
	return (
		formMethod === undefined &&
		currentUrl.pathname === nextUrl.pathname &&
		currentUrl.search === nextUrl.search &&
		currentUrl.hash !== nextUrl.hash
	);
}
