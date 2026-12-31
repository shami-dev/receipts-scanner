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
 * When the user was last told about receipts arriving by email, in Unix
 * seconds — the arrival notice counts only what came in after it. Written
 * only by `resources/email-seen`: when the notice is closed, and once a visit
 * to /to-review (everything is in view there) has rendered. Per
 * device: a notice seen on a phone still shows once on a laptop. Not signed —
 * a tampered value only changes which arrivals this visitor is told about.
 */
export const emailSeenCookie = createCookie("email-seen", {
	path: "/",
	sameSite: "lax",
	httpOnly: true,
	maxAge: 60 * 60 * 24 * 365,
});

/**
 * Parse the last-told time, or `null` when absent or not a whole number of
 * seconds that a `Date` can hold.
 */
export async function parseEmailSeen(request: Request): Promise<Date | null> {
	const value: unknown = await emailSeenCookie.parse(
		request.headers.get("Cookie"),
	);
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
		return null;
	}
	const seen = new Date(value * 1000);
	return Number.isNaN(seen.getTime()) ? null : seen;
}

/**
 * The `Set-Cookie` header that moves the last-told time to `seconds` — never
 * past now, and never backwards: closing a notice in one tab must not undo a
 * /to-review visit in another and announce what was already seen.
 */
export async function advanceEmailSeen(
	request: Request,
	seconds: number,
): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const previous = await parseEmailSeen(request);
	const next = Math.max(
		Math.min(seconds, now),
		previous ? previous.getTime() / 1000 : 0,
	);
	return emailSeenCookie.serialize(next);
}

/**
 * Marks a visitor who opened the read-only demo (`demo.server.ts`). Not
 * signed: it grants only the sample account, which is public. Half a day, like
 * a session, so an old visit doesn't keep turning up later.
 */
export const demoCookie = createCookie("demo", {
	path: "/",
	sameSite: "lax",
	httpOnly: true,
	maxAge: 60 * 60 * 12,
});
