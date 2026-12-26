const RELOADED_AT = "chunk-reloaded-at";

/** How soon after one reload a second is taken for a loop. */
const RELOAD_GAP_MS = 60_000;

/**
 * Loads a part of a page that isn't in its first download.
 *
 * A tab left open across a deploy asks for a file that is gone by then. React
 * Router reloads the page when that happens to a whole route, and this does the
 * same for a part of one. Where a reload can't help — offline, or just tried —
 * the error goes to the caller instead.
 */
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
	try {
		return await load();
	} catch (error) {
		if (import.meta.env.SSR || !navigator.onLine || !mayReload()) throw error;
		console.error("Couldn't load a part of this page, reloading it", error);
		window.location.reload();
		// Never settles, so nothing is drawn in the moment before the reload.
		return new Promise<T>(() => undefined);
	}
}

/** Whether no reload was made here lately; if so, notes that one is now. */
function mayReload(): boolean {
	try {
		const last = Number(sessionStorage.getItem(RELOADED_AT));
		if (Date.now() - last < RELOAD_GAP_MS) return false;
		sessionStorage.setItem(RELOADED_AT, String(Date.now()));
		return true;
	} catch {
		// Without storage a loop couldn't be noticed, so don't start one.
		return false;
	}
}
