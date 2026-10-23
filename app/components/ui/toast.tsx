import { type ReactNode, useEffect, useRef, useState } from "react";
import { XIcon } from "~/components/icons";

/**
 * A transient notice, pinned to the bottom-right corner instead of pushing the
 * page down the way the old in-flow `Panel`/`alert` banners did.
 *
 * `success`/`neutral` are for the outcome of something the user just did and
 * has already navigated away from — "Receipt saved", "Receipt discarded" —
 * where the outcome is also still visible elsewhere on the page (the receipt
 * is in the spending figure, or gone from the queue). Those disappear on a
 * timer (`TOAST_DURATION_MS`): missing one loses nothing, since the page still
 * says the same thing.
 *
 * `warning`/`error` are for a one-shot failure or notice that is *not*
 * reflected anywhere else — a failed save, a dead review link. Those do not
 * auto-dismiss (see the tone check in the timer effect below): the toast is
 * the only record of what happened, so only the close button or a fresh
 * attempt landing clears it.
 *
 * Still not for anything the user has to read at leisure or that belongs next
 * to the field it's about — a validation error sitting above the input it
 * concerns stays inline.
 *
 * The positioner and the body are daisyUI's own `toast` + `alert`; `z-50` puts
 * it over the app nav (`z-40`) — see the z-order note in `app/app.css`.
 */
export type ToastTone = "success" | "neutral" | "warning" | "error";

/**
 * How long a `success`/`neutral` confirmation stays up before it dismisses
 * itself. `warning`/`error` skip this entirely — see the tone check below.
 *
 * A self-clearing message is a time limit on content, which WCAG 2.2.1 asks
 * you to let the user turn off, adjust or extend. Two of the three: the timer
 * stops while the toast is hovered or holds focus (so reading or tabbing to
 * the close button never races it), and the `X` ends it early. It is not
 * turned off outright because the message is a confirmation of something the
 * user just did and is repeated by the page's own state — the receipt is in
 * the spending figure, or gone from the queue — so nothing is lost when it
 * goes.
 */
const TOAST_DURATION_MS = 6000;

/** Tones with nothing else on the page still saying what happened — see above. */
const PERSISTENT_TONES: ReadonlySet<ToastTone> = new Set(["warning", "error"]);

// Soft for every tone — a status is a tint with role-coloured ink, never a
// solid fill (see the semantic-scale note in `app/app.css`); `shadow-lg` below
// gives it the edge to float above the page on.
const TONE_CLASS: Record<ToastTone, string> = {
	success: "alert alert-soft alert-success",
	// The quiet grey alert rather than a bare one: daisyUI's untoned `.alert`
	// fills with `base-200` and borders in the very same `base-200`, leaving it
	// no edge of its own to float above the page on.
	neutral: "alert alert-soft",
	warning: "alert alert-soft alert-warning",
	error: "alert alert-soft alert-error",
};

interface ToastProps {
	tone?: ToastTone;
	/** Overrides the self-dismissal delay, in ms. */
	duration?: number;
	/**
	 * Stays until closed, whatever the tone — for a notice about something that
	 * happened while the user was away (the email-arrival notice), which they
	 * may not be looking at when it appears.
	 */
	persistent?: boolean;
	/** Called by the timer and by the close button — unmount the toast here. */
	onDismiss: () => void;
	children: ReactNode;
}

export function Toast({
	tone = "neutral",
	duration = TOAST_DURATION_MS,
	persistent = false,
	onDismiss,
	children,
}: ToastProps) {
	// Read through a ref so an inline `onDismiss` closure — a new function on
	// every render — cannot restart the timer, which would hold a toast open for
	// as long as its page kept re-rendering.
	const dismiss = useRef(onDismiss);
	dismiss.current = onDismiss;

	// Held while the pointer is over the toast or focus is inside it — see
	// `TOAST_DURATION_MS`. Leaving restarts the full delay rather than resuming
	// what was left of it: the point is to give the reader time, and a toast
	// that vanishes half a second after they look away has not done that.
	const [held, setHeld] = useState(false);

	useEffect(() => {
		if (held || persistent || PERSISTENT_TONES.has(tone)) return;
		const timer = window.setTimeout(() => dismiss.current(), duration);
		return () => window.clearTimeout(timer);
	}, [duration, held, persistent, tone]);

	return (
		<div className="toast toast-end z-50">
			{/* `<output>` carries an implicit `role="status"` /
			 * `aria-live="polite"` (as in `ui/banner.tsx`), so the
			 * message is announced without stealing focus from wherever the
			 * arrival navigation left it.
			 *
			 * The hold handlers sit on the card rather than the positioner around
			 * it — that one is a bare `div`, and a bare `div` has no business
			 * carrying interaction. `onFocus`/`onBlur` rather than the focusin/out
			 * listeners they are named after: React's are the bubbling version, so
			 * focus landing on the close button inside is what they report. */}
			<output
				className={`${TONE_CLASS[tone]} max-w-sm shadow-lg`}
				onMouseEnter={() => setHeld(true)}
				onMouseLeave={() => setHeld(false)}
				onFocus={() => setHeld(true)}
				onBlur={() => setHeld(false)}
			>
				<div className="flex items-center gap-4">
					<span className="text-sm">{children}</span>
					{/* `text-current` keeps the glyph in the alert's own ink: daisyUI's
					 * `.btn`/`.btn-ghost` re-declare `color` as `base-content`, the
					 * *page's* ink. On the old solid fills that was load-bearing
					 * (1.15:1 on night's teal `success`); on today's soft tints it
					 * keeps the close button in the tone's colour, like the text
					 * beside it. See docs/design-tokens.md § "daisyUI components". */}
					<button
						type="button"
						className="btn btn-square btn-ghost btn-xs shrink-0 text-current"
						onClick={onDismiss}
						aria-label="Dismiss"
					>
						<XIcon aria-hidden className="h-4 w-4" />
					</button>
				</div>
			</output>
		</div>
	);
}
