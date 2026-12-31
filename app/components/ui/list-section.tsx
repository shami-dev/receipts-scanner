import type { ReactNode } from "react";
import { CaretDownIcon } from "~/components/icons";

/**
 * A titled list with no box: a 44px header row over a hairline, then the
 * caller's rows, each at least 44px and closed by a hairline of its own
 * (`LIST_ROW`). For lists that sit straight on the page's ground; a boxed
 * panel is `~/components/dashboard/panel-card`.
 */
export function ListSection({
	title,
	note,
	meta,
	className = "",
	children,
}: {
	title: string;
	/** Beside the title, small and muted — "at Larkmoor Market". */
	note?: ReactNode;
	/** Right side of the header row — a filter, a link. */
	meta?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<section className={`min-w-0 ${className}`}>
			<header className="flex min-h-11 items-center justify-between gap-4 border-hairline border-b">
				<h2 className="shrink-[99] font-semibold text-base">
					<span className="whitespace-nowrap">{title}</span>
					{note && (
						<span className="font-normal text-base-content/80 text-xs">
							{" "}
							{note}
						</span>
					)}
				</h2>
				{/* A 44px control over the hairline, not on top of it: every section's
				 * header is one height, so two side by side share a line. */}
				{meta && <div className="-my-px flex min-w-0">{meta}</div>}
			</header>
			{children}
		</section>
	);
}

/** One row's height and closing hairline; pair with `row-wash` when it's tappable. */
export const LIST_ROW = "min-h-11 border-hairline border-b";

/** The list's one line when it has no rows. */
export function ListEmpty({ children }: { children: ReactNode }) {
	return (
		<p className="border-hairline border-b py-3 text-base-content/80 text-sm">
			{children}
		</p>
	);
}

/**
 * "Show all 15 subcategories" under a capped list, and "Show fewer" once open.
 * The caret turns over rather than swapping, so it reads as one control in
 * both directions.
 */
export function ListToggle({
	expanded,
	onToggle,
	collapsedLabel,
}: {
	expanded: boolean;
	onToggle: () => void;
	collapsedLabel: string;
}) {
	return (
		<button
			type="button"
			aria-expanded={expanded}
			onClick={onToggle}
			className="focus-ring inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-field font-medium text-sm hover:underline"
		>
			{expanded ? "Show fewer" : collapsedLabel}
			<CaretDownIcon
				aria-hidden="true"
				className={`h-3 w-3 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
			/>
		</button>
	);
}
