import { createCookieSessionStorage, redirect } from "react-router";
import type { ToastTone } from "~/components/ui/toast";
import {
	isToastPicture,
	type ToastPicture,
} from "~/components/ui/toast-pictures";
import { env } from "~/lib/env.server";

/**
 * A one-shot toast carried across a redirect: an action (or a loader bouncing
 * a dead link) says what just happened, and the loader of the page it lands on
 * reads it back exactly once.
 *
 * Replaces the old `?saved=1` / `?deleted=1` / `?missing=1` flags, which each
 * page had to capture into state and strip back off the URL with a second,
 * loader-re-running navigation — and which a refresh or a copied link could
 * replay. A cookie read by the landing loader is gone by the time the page
 * renders, so a refresh finds nothing.
 *
 * One reader per request: only the page route's own loader calls `readFlash`,
 * never a layout — nested loaders run in parallel, and two of them reading and
 * clearing the same cookie would race (see "Session Gotchas" in the React
 * Router sessions docs).
 */
export type FlashToast = {
	/** Fresh per flash, so a dismissal never swallows the next identical one. */
	id: string;
	tone: ToastTone;
	picture: ToastPicture;
	title: string;
	text?: string;
	/**
	 * A page to open, or what to undo: a cookie can't carry anything else to run.
	 */
	action?: { label: string; to: string } | { label: string; undo: Undoable };
};

/** An ended review to bring back by its token, or a deleted receipt by its id. */
export type Undoable = { review: string } | { receipt: string };

type FlashData = { toast: FlashToast };

const flashStorage = createCookieSessionStorage<
	Record<string, never>,
	FlashData
>({
	cookie: {
		name: "flash",
		path: "/",
		sameSite: "lax",
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		// Signed: the message is rendered as the app's own voice, so it must be
		// one the app wrote. Reuses the one secret every request already needs.
		secrets: [env.BETTER_AUTH_SECRET],
		// Long enough for the redirect to land, short enough that a flash whose
		// destination never read it (the loader threw) doesn't turn up later on
		// some unrelated page.
		maxAge: 60,
	},
});

/** The `Set-Cookie` headers that hand `toast` to the next page's loader. */
export async function flashHeaders(
	toast: Omit<FlashToast, "id">,
): Promise<Headers> {
	const session = await flashStorage.getSession();
	session.flash("toast", { ...toast, id: crypto.randomUUID() });
	return new Headers({
		"Set-Cookie": await flashStorage.commitSession(session),
	});
}

/** `redirect(url)` with a toast for the page it lands on. */
export async function redirectWithToast(
	url: string,
	toast: Omit<FlashToast, "id">,
): Promise<Response> {
	return redirect(url, { headers: await flashHeaders(toast) });
}

/**
 * The toast waiting for this request, if any, and the headers that clear it —
 * the loader must send those back (`data(…, { headers })`), or the next
 * navigation shows the same toast again. Empty headers when there was none, so
 * a page without a flash doesn't set a cookie on every load.
 */
export async function readFlash(
	request: Request,
): Promise<{ toast: FlashToast | null; headers: Headers }> {
	const headers = new Headers();
	const session = await flashStorage.getSession(request.headers.get("Cookie"));
	const toast = session.get("toast");
	if (toast === undefined) {
		return { toast: null, headers };
	}
	headers.append("Set-Cookie", await flashStorage.destroySession(session));
	return { toast: isFlashToast(toast) ? toast : null, headers };
}

const TONES: ReadonlySet<string> = new Set<ToastTone>([
	"success",
	"neutral",
	"warning",
	"error",
]);

function isFlashToast(value: unknown): value is FlashToast {
	if (typeof value !== "object" || value === null) return false;
	const { id, tone, picture, title, text, action } = value as Record<
		string,
		unknown
	>;
	return (
		typeof id === "string" &&
		typeof tone === "string" &&
		TONES.has(tone) &&
		// Also what turns away a cookie set just before a deploy changed the shape.
		isToastPicture(picture) &&
		typeof title === "string" &&
		(text === undefined || typeof text === "string") &&
		(action === undefined || isFlashAction(action))
	);
}

function isFlashAction(value: unknown): boolean {
	return (
		typeof value === "object" &&
		value !== null &&
		"label" in value &&
		typeof value.label === "string" &&
		(("to" in value && typeof value.to === "string") ||
			("undo" in value && isUndoable(value.undo)))
	);
}

function isUndoable(value: unknown): value is Undoable {
	return (
		typeof value === "object" &&
		value !== null &&
		(("review" in value && typeof value.review === "string") ||
			("receipt" in value && typeof value.receipt === "string"))
	);
}
