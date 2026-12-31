import { useEffect } from "react";
import { useRevalidator } from "react-router";

/**
 * How often the page checks on emails still being read. One run takes a minute
 * or two, so a new batch of receipts shows up soon after it lands.
 */
const REFRESH_MS = 15_000;

/**
 * Reloads the page's data every {@link REFRESH_MS} while an email is being
 * read, and at once when the tab comes back into view. Skipped while hidden or
 * offline: a reload that can't reach the server would swap the page for the
 * error screen. Ends by itself, as an email is done, failed, or past the stale
 * window within minutes.
 */
export function useRefreshWhileScanning(isScanning: boolean) {
	const { revalidate, state } = useRevalidator();
	useEffect(() => {
		// Waits out a reload already in flight; this runs again when it ends.
		if (!isScanning || state !== "idle") return;
		const refresh = () => {
			if (document.visibilityState === "visible" && navigator.onLine) {
				revalidate();
			}
		};
		const timer = window.setInterval(refresh, REFRESH_MS);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [isScanning, state, revalidate]);
}
