import type { ReactNode } from "react";

/**
 * One row covers every file listed anywhere in Flow A — the selection list, the
 * unfinished-reviews panel, the all-duplicates list, the on-hold list, and the
 * batch-results panel.
 *
 * The trailing `action` slot takes whatever that state needs: Remove, Resume,
 * Review, Try again, Replace file. `children` sit below the detail line for the
 * inline Resume / Start over choice.
 */
interface FileRowProps {
	/** A `<FileThumb>`. */
	thumb: ReactNode;
	/** The mono filename, or a plain-language summary when `mono` is false. */
	title: ReactNode;
	mono?: boolean;
	/** `<Badge>` elements, plus any inline note beside them. */
	badges?: ReactNode;
	/** The secondary line under the title. */
	detail?: ReactNode;
	/** Trailing control(s). */
	action?: ReactNode;
	/** Inline controls rendered below the detail line. */
	children?: ReactNode;
	align?: "start" | "center";
	/** Excluded / on-hold styling: tinted row. */
	dimmed?: boolean;
	/** One-line variant for the all-duplicates and on-hold lists. */
	compact?: boolean;
	/**
	 * The whole row opens the one link in `action` that has the `row-link` class
	 * (see app.css). Any other control in the row needs `relative z-10`. Not for
	 * `compact` rows.
	 */
	rowLink?: boolean;
}

export function FileRow({
	thumb,
	title,
	mono = true,
	badges,
	detail,
	action,
	children,
	align = "start",
	dimmed,
	compact,
	rowLink,
}: FileRowProps) {
	const tint = dimmed ? "bg-base-200/50" : "";
	const host = rowLink ? "row-link-host" : "";

	if (compact) {
		return (
			<li className={`flex items-center gap-4 px-5 py-3 ${tint}`}>
				{thumb}
				<span className="min-w-0 grow truncate font-mono text-xs text-base-content/70">
					{title}
				</span>
				{badges}
				{action}
			</li>
		);
	}

	return (
		<li
			className={`flex flex-wrap gap-x-4 gap-y-2 px-5 py-4 ${align === "center" ? "items-center" : "items-start"} ${tint} ${host}`}
		>
			{thumb}
			{/*
			 * `flex-1` (basis 0) plus this min-width is what makes the row wrap
			 * predictably: the wrap decision clamps to the 192px floor instead
			 * of this div's full unwrapped title+badge width, so a long store
			 * name can't shrink this column so far that the badge overflows
			 * into `action`'s space — it wraps the whole row instead.
			 */}
			<div className="min-w-48 flex-1">
				<div className="flex flex-wrap items-center gap-3">
					<span
						className={`truncate text-sm ${mono ? "font-mono" : "font-medium"}`}
					>
						{title}
					</span>
					{badges}
				</div>
				{detail && (
					// A `<div>`, since `detail` can hold a `<details>`, which a `<p>` can't.
					<div className="mt-1 text-xs text-base-content/70">{detail}</div>
				)}
				{children && (
					<div className="mt-3 flex flex-wrap items-center gap-2">
						{children}
					</div>
				)}
			</div>
			{action && <div className="ml-auto shrink-0">{action}</div>}
		</li>
	);
}
