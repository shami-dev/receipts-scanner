import type { ReactNode } from "react";
import { XIcon } from "~/components/icons";

/**
 * The single shape for every dismissible or informational cue in the review
 * flow — icon left, a title and one detail line, actions right (wrapping
 * below the text on a narrow screen). Replaces six hand-rolled cues that had
 * drifted apart on radius (`rounded-field` vs `rounded-box`), padding (`px-4`
 * vs `px-5`) and button size (`btn-xs` vs `btn-sm`) — see docs/design-tokens.md
 * § Banner.
 *
 * `success`/`info`/`warning`/`danger` are the four status roles — `danger` is
 * "can't save, or the save already failed", stronger than `warning`'s "check
 * this, but Save still works". `neutral` is for a banner that states a fact
 * or constraint rather than a status.
 *
 * An `<output>`, carrying the implicit `role="status"`/`aria-live="polite"`
 * the review cues rely on to be announced when they appear mid-edit.
 */
export type BannerTone = "success" | "info" | "warning" | "danger" | "neutral";

const TONE_CLASS: Record<BannerTone, string> = {
	success: "border-success bg-success/10",
	info: "border-info bg-info/10",
	warning: "border-warning bg-warning/10",
	danger: "border-error bg-error/10",
	neutral: "border-hairline bg-base-200/50",
};

const ICON_CLASS: Record<BannerTone, string> = {
	success: "text-success",
	info: "text-info",
	warning: "text-warning",
	danger: "text-error",
	neutral: "text-base-content/70",
};

interface BannerProps {
	tone: BannerTone;
	/** Sized `h-5 w-5` — see the tone → glyph table in docs/design-tokens.md. */
	icon: ReactNode;
	title: ReactNode;
	detail?: ReactNode;
	/** Buttons (or other trailing content), wrapped below the detail line. */
	actions?: ReactNode;
	/** Renders a top-right dismiss `X` for a banner the user can clear. */
	onDismiss?: () => void;
	/**
	 * Names the region for assistive tech when `title`'s visible text isn't a
	 * good landmark name on its own (e.g. it restates a count that changes).
	 */
	ariaLabel?: string;
	/**
	 * `div` drops the banner's own live region, for a banner rendered inside
	 * one that is already mounted (a region has to exist before its content
	 * does, or some screen readers never announce it).
	 */
	as?: "output" | "div";
	className?: string;
}

export function Banner({
	tone,
	icon,
	title,
	detail,
	actions,
	onDismiss,
	ariaLabel,
	as: Tag = "output",
	className,
}: BannerProps) {
	return (
		<Tag
			aria-label={ariaLabel}
			className={`block rounded-box border px-5 py-4 ${TONE_CLASS[tone]} ${className ?? ""}`}
		>
			<div className="flex items-start gap-3">
				<span
					aria-hidden="true"
					className={`mt-0.5 shrink-0 ${ICON_CLASS[tone]}`}
				>
					{icon}
				</span>
				<div className="min-w-0 grow">
					<p className="text-pretty text-sm font-medium">{title}</p>
					{detail && (
						<p className="mt-1 max-w-prose text-pretty text-xs text-base-content/70">
							{detail}
						</p>
					)}
					{actions && (
						<div className="mt-3 flex flex-wrap items-center gap-2">
							{actions}
						</div>
					)}
				</div>
				{onDismiss && (
					<button
						type="button"
						className="btn btn-square btn-ghost btn-xs shrink-0"
						onClick={onDismiss}
						aria-label="Dismiss"
					>
						<XIcon aria-hidden className="h-4 w-4" />
					</button>
				)}
			</div>
		</Tag>
	);
}
