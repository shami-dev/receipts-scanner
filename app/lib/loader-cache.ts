/**
 * A short-lived, in-memory copy of a page's loader data, so going back (or
 * following a link) to a page seen a moment ago shows it at once instead of
 * waiting on the server again.
 *
 * Browser-only and per tab: a module-level `Map` that lives as long as the
 * page does. Entries are keyed by pathname + search — the exact URL the data
 * was loaded for — and expire after `TTL_MS`, which bounds how stale another
 * tab or device's changes can look here.
 *
 * Anything this tab changes goes through an action, and the root
 * `clientMiddleware` calls `clearLoaderCache()` on every non-GET request, so a
 * save, delete or sign-out is never followed by a cached page from before it.
 *
 * Not for `Cache-Control` on `.data`: the revalidation after an action
 * refetches the same URL, and an HTTP cache would hand back the stale copy.
 */

const TTL_MS = 60_000;

/** Every `?q=` keystroke and "Load more" is its own entry; keep the newest. */
const MAX_ENTRIES = 30;

type Entry = { data: unknown; storedAt: number };

const entries = new Map<string, Entry>();

/**
 * Bumped by every clear. A load that started before an action and finishes
 * after it read the database before the change, so it must not be stored.
 */
let generation = 0;

function keyOf(url: URL): string {
	return `${url.pathname}${url.search}`;
}

/** Drop every entry — called before any action runs. */
export function clearLoaderCache(): void {
	entries.clear();
	generation++;
}

/** Drop the entries whose URL matches, without touching in-flight loads. */
export function evictLoaderCache(matches: (url: URL) => boolean): void {
	for (const key of entries.keys()) {
		if (matches(new URL(key, "http://cache.local"))) entries.delete(key);
	}
}

/**
 * Whether a navigation to `nextUrl` will be answered from this cache — for
 * the parent routes' `shouldRevalidate`. React Router's framework mode reloads
 * every parent loader on every navigation, so without this a cache hit still
 * waits on a server request for the root and app layout data.
 *
 * Never after a submission (`formMethod` set): that revalidation is the one
 * that must see the change. Never when the URL isn't changing either — that
 * is a `useRevalidator().revalidate()` or a click on the current page, both
 * asking for fresh data. An action's redirect carries no `formMethod`, but the
 * action emptied the cache first (see `generation`), so it can't hit.
 */
export function servedFromLoaderCache(
	{
		currentUrl,
		nextUrl,
		formMethod,
	}: { currentUrl: URL; nextUrl: URL; formMethod?: string },
	now: number = Date.now(),
): boolean {
	if (formMethod !== undefined) return false;
	if (keyOf(currentUrl) === keyOf(nextUrl)) return false;
	const hit = entries.get(keyOf(nextUrl));
	return hit !== undefined && now - hit.storedAt < TTL_MS;
}

function deferredIn(data: unknown): Promise<unknown>[] {
	return typeof data === "object" && data !== null
		? Object.values(data).filter((value) => value instanceof Promise)
		: [];
}

/**
 * The cached data for `request`'s URL if it is fresh, otherwise `load()`'s —
 * which is then stored for next time.
 *
 * `forget` maps the data to the copy that is stored: anything that must show
 * only once (the flash toast) is removed there, or going back would replay
 * "Receipt deleted". The fresh result is returned untouched.
 *
 * A deferred (streamed) promise in the data is stored as-is and handed to
 * every later render, so one that rejects takes its entry with it: catching
 * errors in the loader, as the dashboard's price panel does, doesn't cover a
 * response cut off halfway by the next navigation.
 */
export async function withLoaderCache<T>(
	request: Request,
	load: () => Promise<T>,
	{
		forget = (data) => data,
		now = Date.now,
	}: { forget?: (data: T) => T; now?: () => number } = {},
): Promise<T> {
	const key = keyOf(new URL(request.url));
	const hit = entries.get(key);
	if (hit !== undefined && now() - hit.storedAt < TTL_MS) {
		// `T` is what this same route's loader stored under this key.
		return hit.data as T;
	}
	entries.delete(key);

	const startedIn = generation;
	const data = await load();
	if (startedIn === generation) {
		const storedAt = now();
		// One-off URLs (a search, a "Load more") are rarely asked for again, so
		// expired entries are swept here rather than left to the cap.
		for (const [cached, entry] of entries) {
			if (storedAt - entry.storedAt >= TTL_MS) entries.delete(cached);
		}
		const entry = { data: forget(data), storedAt };
		entries.set(key, entry);
		for (const streamed of deferredIn(entry.data)) {
			streamed.catch(() => {
				if (entries.get(key) === entry) entries.delete(key);
			});
		}
		if (entries.size > MAX_ENTRIES) {
			const oldest = entries.keys().next();
			if (!oldest.done) entries.delete(oldest.value);
		}
	}
	return data;
}
