import { redirectDocument } from "react-router";

/**
 * A page that stays open across a deploy goes on with the code it was loaded
 * with, while the server answers with data for the new one. Where the two
 * differ the page breaks, and trying again inside the app can't mend it.
 *
 * So the root loader sends the server's version along, and the root
 * `clientMiddleware` compares it with the page's own after every load. When
 * they differ, the address is opened anew, which brings the new code.
 */

/** Put in at build time, the same in the browser's code and the server's. */
declare const __APP_VERSION__: string;
export const APP_VERSION: string =
	typeof __APP_VERSION__ === "undefined" ? "test" : __APP_VERSION__;

const RELOADED_FOR = "reloaded-for-version";

/** Whether this tab was already reloaded for `version`, which notes it. */
function wasReloadedFor(version: string): boolean {
	try {
		if (sessionStorage.getItem(RELOADED_FOR) === version) return true;
		sessionStorage.setItem(RELOADED_FOR, version);
		return false;
	} catch {
		// No storage, so nothing would stop it from reloading again and again.
		return true;
	}
}

/**
 * The answer that opens `url` anew when `served`, the root loader's data, comes
 * from another version than this page, or null. Once for each version: should
 * the reload bring back the old code, the page stays as it is.
 */
export function reloadForVersion(
	served: unknown,
	url: string,
): Response | null {
	if (typeof served !== "object" || served === null) return null;
	if (!("version" in served) || typeof served.version !== "string") return null;
	if (served.version === APP_VERSION || wasReloadedFor(served.version)) {
		return null;
	}
	const { pathname, search } = new URL(url);
	return redirectDocument(pathname + search);
}
