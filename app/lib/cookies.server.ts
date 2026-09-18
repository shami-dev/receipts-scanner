import { createCookie } from "react-router";
import { isTheme, type Theme } from "~/lib/theme";

/**
 * The one thing the app remembers about a visitor without a login: which theme
 * they picked. Value is `"winter"` or `"night"` and is written *only* when the
 * nav toggle is used to make an explicit choice; while it is absent the app
 * follows the OS `prefers-color-scheme` (daisyUI applies the `night` block under
 * `@media (prefers-color-scheme: dark)` on its own — see `app/app.css`).
 *
 * Read in the root loader so `<html data-theme>` is correct in the server render
 * and there is no flash of the wrong theme. Not signed: it carries no authority,
 * only a preference, and a tampered value is clamped back to the two valid ones.
 */
export const themeCookie = createCookie("theme", {
	path: "/",
	sameSite: "lax",
	httpOnly: true,
	maxAge: 60 * 60 * 24 * 365,
});

/** Parse the request's theme cookie, returning a valid theme or `null`. */
export async function parseTheme(request: Request): Promise<Theme | null> {
	const value = await themeCookie.parse(request.headers.get("Cookie"));
	return isTheme(value) ? value : null;
}

/**
 * The dashboard's last-chosen period, so leaving /dashboard and coming back
 * (nav link, post-save redirect) lands on the same period instead of snapping
 * to the current month. The URL still wins when it carries `?range=`; this only
 * fills in when it doesn't. Written by the dashboard loader itself, so no
 * action round trip. Not signed — a tampered value is re-validated by the loader.
 */
export const dashboardRangeCookie = createCookie("dashboard-range", {
	path: "/",
	sameSite: "lax",
	httpOnly: true,
	maxAge: 60 * 60 * 24 * 365,
});

export type SavedDashboardRange = {
	range: string;
	from: string;
	to: string;
};

/** Parse the saved period, or `null` when absent or not the expected shape. */
export async function parseDashboardRange(
	request: Request,
): Promise<SavedDashboardRange | null> {
	const value: unknown = await dashboardRangeCookie.parse(
		request.headers.get("Cookie"),
	);
	if (typeof value !== "object" || value === null) return null;
	const { range, from, to } = value as Record<string, unknown>;
	if (typeof range !== "string") return null;
	return {
		range,
		from: typeof from === "string" ? from : "",
		to: typeof to === "string" ? to : "",
	};
}
