import type { ReactNode } from "react";

/**
 * The section shell every Flow C dashboard panel is built from: a flat
 * `rounded-box` border, an optional header row (title left, meta right) and an
 * optional footer row, both `px-5 py-3.5` with a hairline divider.
 *
 * This is not `~/components/ui/panel` (Flow A): that one carries a `warning`
 * tint the dashboard never uses, and the dashboard needs a `primary` tint (the
 * "one thing worth knowing" card is the page's single emphasised element) plus
 * `dashed` (its locked variant) and `deferred` (the "not built yet" panel) —
 * tones that would be dead weight in the upload flow.
 */
export type PanelCardTone = "neutral" | "primary" | "dashed" | "deferred";

const TONE: Record<PanelCardTone, { root: string; edge: string }> = {
	neutral: { root: "border-base-300", edge: "border-base-300" },
	primary: {
		root: "border-primary/40 bg-primary/10",
		edge: "border-primary/25",
	},
	dashed: {
		root: "border-base-300 border-dashed bg-base-200/40",
		edge: "border-base-300",
	},
	deferred: {
		root: "border-base-content/25 bg-base-200/70",
		edge: "border-base-content/15",
	},
};

interface PanelCardProps {
	tone?: PanelCardTone;
	/** Left side of the header row. Omit both title and meta for no header. */
	title?: ReactNode;
	/** Right side of the header row — a string, a `<span>`, or a badge. */
	meta?: ReactNode;
	/** Rendered in a bordered footer row when present. */
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
}

export function PanelCard({
	tone = "neutral",
	title,
	meta,
	footer,
	className,
	children,
}: PanelCardProps) {
	const t = TONE[tone];
	return (
		<section
			className={`rounded-box border ${t.root}${className ? ` ${className}` : ""}`}
		>
			{(title || meta) && (
				<header
					className={`flex flex-wrap items-baseline justify-between gap-4 border-b px-5 py-3.5 ${t.edge}`}
				>
					{title ? (
						<h3 className="font-medium text-base">{title}</h3>
					) : (
						<span />
					)}
					{meta}
				</header>
			)}
			{children}
			{footer && (
				<div className={`border-t px-5 py-3.5 ${t.edge}`}>{footer}</div>
			)}
		</section>
	);
}
