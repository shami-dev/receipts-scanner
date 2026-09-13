import { type ReactNode, useEffect, useRef, useState } from "react";
import { XIcon } from "~/components/icons";

/**
 * A transient confirmation, pinned to the bottom-right corner and gone a few
 * seconds later.
 *
 * This is for the outcome of something the user just did and has already
 * navigated away from — "Receipt saved", "Receipt discarded" — where the old
 * in-flow `Panel` banner pushed the whole page down on arrival and then sat
 * there for the rest of the session. A toast is out of the flow, so nothing
 * reflows, and it takes itself away.
 *
 * Not for anything the user has to act on or read at leisure: it disappears on
 * a timer (`TOAST_DURATION_MS`), so an error, a refusal or a next step stays a
 * `Panel` or an `alert` in the flow. `success` is the affirmative outcome;
 * `neutral` is one that merely happened (a discard is not a win).
 *
 * The positioner and the body are daisyUI's own `toast` + `alert`; `z-50` puts
 * it over the app nav (`z-40`) — see the z-order note in `app/app.css`.
 */
export type ToastTone = "success" | "neutral";

/**
 * How long a confirmation stays up before it dismisses itself.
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

const TONE_CLASS: Record<ToastTone, string> = {
	success: "alert alert-success",
	// The quiet grey alert rather than a bare one: daisyUI's untoned `.alert`
	// fills with `base-200` and borders in the very same `base-200`, leaving it
	// no edge of its own to float above the page on.
	neutral: "alert alert-soft",
};

interface ToastProps {
	tone?: ToastTone;
	/** Overrides the self-dismissal delay, in ms. */
	duration?: number;
	/** Called by the timer and by the close button — unmount the toast here. */
	onDismiss: () => void;
	children: ReactNode;
}

export function Toast({
	tone = "neutral",
	duration = TOAST_DURATION_MS,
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
		if (held) return;
		const timer = window.setTimeout(() => dismiss.current(), duration);
		return () => window.clearTimeout(timer);
	}, [duration, held]);

	return (
		<div className="toast toast-end z-50">
			{/* `<output>` carries an implicit `role="status"` /
			 * `aria-live="polite"` (as in `review/reconciliation-cue.tsx`), so the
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
					{/* `text-current` is load-bearing, not decoration: daisyUI's
					 * `.btn`/`.btn-ghost` re-declare `color` as `base-content`, which
					 * is the *page's* ink, not the alert's. On night's `success` fill
					 * that put a near-white glyph on bright teal at 1.15:1 — this
					 * inherits the alert's own `success-content` instead (10.4:1
					 * night, 9.6:1 winter). See docs/design-tokens.md § "daisyUI
					 * components". */}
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
