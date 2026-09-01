import type { ReactNode } from "react";

/**
 * The verdict tones a file row can carry, from Flow A's five states.
 *
 * `checking` is the "no verdict yet" state — pre-flight runs concurrently and
 * takes a moment — so it stays ghost with a spinner at every tone the design
 * offers. The other four map straight onto daisyUI's status colours.
 */
export type StatusTone =
	| "success"
	| "neutral"
	| "warning"
	| "error"
	| "checking";

const TONE_CLASS: Record<StatusTone, string> = {
	success: "badge badge-sm badge-success",
	// "Already scanned" reads as the system saving you money, not a rejection —
	// hence neutral + soft rather than warning.
	neutral: "badge badge-sm badge-neutral badge-soft",
	warning: "badge badge-sm badge-warning",
	error: "badge badge-sm badge-error",
	checking: "badge badge-sm badge-ghost gap-1",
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
