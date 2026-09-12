import { type ReactNode, useEffect, useRef } from "react";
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
 * a timer, so an error, a refusal or a next step stays a `Panel` or an
 * `alert` in the flow. `success` is the affirmative outcome; `neutral` is one
 * that merely happened (a discard is not a win).
 *
 * The positioner and the body are daisyUI's own `toast` + `alert`; `z-50` puts
 * it over the app nav (`z-40`) — see the z-order note in `app/app.css`.
 */
export type ToastTone = "success" | "neutral";

/** How long a confirmation stays up before it dismisses itself. */
export const TOAST_DURATION_MS = 6000;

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

	useEffect(() => {
		const timer = window.setTimeout(() => dismiss.current(), duration);
		return () => window.clearTimeout(timer);
	}, [duration]);

	return (
		<div className="toast toast-end z-50">
			{/* `<output>` carries an implicit `role="status"` /
			 * `aria-live="polite"` (as in `review/reconciliation-cue.tsx`), so the
			 * message is announced without stealing focus from wherever the
			 * arrival navigation left it. */}
			<output className={`${TONE_CLASS[tone]} max-w-sm shadow-lg`}>
				<div className="flex items-center gap-4">
					<span className="text-sm">{children}</span>
					<button
						type="button"
						className="btn btn-square btn-ghost btn-xs shrink-0"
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
