import type { ReactNode } from "react";

/**
 * A pill for a status word beside other content — a file's scan state, a
 * receipt line's "New subcategory" flag, a totals-match verdict. One padding,
 * one radius, one size (`badge-sm`) for every call site; an optional icon
 * fills a 12px slot before the label (`className="h-3 w-3"` on whatever's
 * passed).
 *
 * Always `badge-soft` — a status is a soft tint with role-coloured ink, never
 * a solid fill, which is what an action looks like (see the semantic-scale
 * note in `app/app.css`). `neutral` is deliberately plain — "already saved"
 * reads as the system saving you money, not a rejection.
 *
 * "Checking…" is `tone="neutral"` with a spinner in the icon slot, not its
 * own tone: `icon={<span className="loading loading-spinner loading-xs" />}`.
 */
export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

// `whitespace-nowrap` on every tone: a multi-word label ("Ready to scan") in a
// narrow row would otherwise break mid-pill, growing it to two lines without
// the row reserving room for that and overlapping the detail line underneath.
// `font-medium` is set here, not left to the caller's own text weight, so the
// same badge doesn't render bolder inside a `font-medium` ancestor (the
// totals-footer's `dt`) than a plain one (the details-panel summary) — the
// two "Totals match" pills looked like different components until this did.
const TONE_CLASS: Record<BadgeTone, string> = {
	neutral:
		"badge badge-sm whitespace-nowrap gap-1 font-medium badge-neutral badge-soft",
	info: "badge badge-sm whitespace-nowrap gap-1 font-medium badge-soft badge-info",
	success:
		"badge badge-sm whitespace-nowrap gap-1 font-medium badge-soft badge-success",
	warning:
		"badge badge-sm whitespace-nowrap gap-1 font-medium badge-soft badge-warning",
	danger:
		"badge badge-sm whitespace-nowrap gap-1 font-medium badge-soft badge-error",
};

interface BadgeProps {
	tone: BadgeTone;
	/** An icon in the 12px slot before the label — size it `h-3 w-3`. */
	icon?: ReactNode;
	/** Layout utilities only (grid placement, truncation) — never a tone override. */
	className?: string;
	children: ReactNode;
	/** Hide from the accessibility tree when the surrounding element already announces the count. */
	"aria-hidden"?: boolean;
}

export function Badge({
	tone,
	icon,
	className,
	children,
	"aria-hidden": ariaHidden,
}: BadgeProps) {
	return (
		<span
			aria-hidden={ariaHidden}
			className={
				className ? `${TONE_CLASS[tone]} ${className}` : TONE_CLASS[tone]
			}
		>
			{icon}
			{children}
		</span>
	);
}
