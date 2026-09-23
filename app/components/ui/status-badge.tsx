import type { ReactNode } from "react";

/**
 * The verdict tones a file row can carry.
 *
 * Each stage of a receipt's life gets its own colour, so "not done yet" never
 * reads as "done":
 *
 * | Tone       | Used for                                        |
 * |------------|-------------------------------------------------|
 * | `checking` | pre-flight still running (spinner)              |
 * | `info`     | "Ready to scan" — picked, nothing spent yet     |
 * | `warning`  | "Needs review" / "Already in To review" — work left |
 * | `neutral`  | "Already saved" — nothing to do, no charge      |
 * | `error`    | a scan that failed                              |
 * | `success`  | "Saved" — the only green, and only once done    |
 *
 * `checking` stays ghost with a spinner at every tone the design offers. The
 * others map onto daisyUI's status colours, always `badge-soft` — a status is a
 * soft tint with role-coloured ink, never a solid fill, which is what an action
 * looks like (see the semantic-scale note in `app/app.css`).
 */
export type StatusTone =
	| "success"
	| "info"
	| "neutral"
	| "warning"
	| "error"
	| "checking";

// `whitespace-nowrap` on every tone: a multi-word label ("Ready to scan") in a
// narrow row would otherwise break mid-pill, growing it to two lines without
// the row reserving room for that and overlapping the detail line underneath.
const TONE_CLASS: Record<StatusTone, string> = {
	success: "badge badge-sm whitespace-nowrap badge-soft badge-success",
	info: "badge badge-sm whitespace-nowrap badge-soft badge-info",
	// "Already saved" reads as the system saving you money, not a rejection —
	// hence neutral + soft rather than warning.
	neutral: "badge badge-sm whitespace-nowrap badge-neutral badge-soft",
	warning: "badge badge-sm whitespace-nowrap badge-soft badge-warning",
	error: "badge badge-sm whitespace-nowrap badge-soft badge-error",
	checking: "badge badge-sm whitespace-nowrap badge-ghost gap-1",
};

interface StatusBadgeProps {
	tone: StatusTone;
	children: ReactNode;
}

export function StatusBadge({ tone, children }: StatusBadgeProps) {
	return (
		<span className={TONE_CLASS[tone]}>
			{tone === "checking" && (
				<span className="loading loading-spinner loading-xs" />
			)}
			{children}
		</span>
	);
}
