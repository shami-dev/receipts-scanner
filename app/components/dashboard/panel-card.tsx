import type { ReactNode } from "react";

/**
 * The boxed panel `/prices` is built from: a flat `rounded-box` ground, an
 * optional header row (title left, meta right) and an optional footer row, both
 * divided by a hairline. The dashboard's own lists have no box — see
 * `~/components/ui/list-section`.
 *
 * The header is `min-h-14` (56px) whether it holds a bare title or a 32px
 * `select-sm`, so the header rules of two panels side by side sit on one line.
 *
 * The body between header and footer is the caller's — `PanelCard` sets no
 * padding there; match the header's `px-4` so a title and its content start at
 * one x. The `<section>` is a flex column so the body can grow when a grid row
 * stretches the panel.
 *
 * This is not `~/components/ui/panel` (Flow A): that one carries a `warning`
 * tint this never uses, and this has a `primary` tint plus `dashed` (its locked
 * variant) and `deferred` (the "not built yet" panel) — tones that would be
 * dead weight in the upload flow.
 */
export type PanelCardTone = "neutral" | "primary" | "dashed" | "deferred";

const TONE: Record<PanelCardTone, { root: string; edge: string }> = {
	neutral: { root: "border border-hairline", edge: "border-hairline" },
	primary: {
		root: "border border-primary/40 bg-primary/10",
		edge: "border-primary/25",
	},
	dashed: {
		root: "border border-hairline border-dashed bg-base-200/40",
		edge: "border-hairline",
	},
	deferred: {
		root: "border border-base-content/25 bg-base-200/70",
		edge: "border-base-content/15",
	},
};

interface PanelCardProps {
	tone?: PanelCardTone;
	/** Left side of the header row. Omit both title and meta for no header. */
	title?: ReactNode;
	/** A one-line caption under the title, saying what the panel shows. */
	description?: ReactNode;
	/** Right side of the header row — a caption, a badge, or a control. */
	meta?: ReactNode;
	/**
	 * Keeps `meta` beside the title however long the title and description
	 * are: they wrap instead of pushing it onto a line below.
	 */
	metaBeside?: boolean;
	/** `h3` for a panel inside a section that has its own `h2`. */
	titleAs?: "h2" | "h3";
	/** Rendered in a bordered footer row when present. */
	footer?: ReactNode;
	className?: string;
	children: ReactNode;
}

export function PanelCard({
	tone = "neutral",
	title,
	description,
	meta,
	metaBeside = false,
	titleAs: Title = "h2",
	footer,
	className,
	children,
}: PanelCardProps) {
	const t = TONE[tone];
	return (
		<section
			className={`flex flex-col rounded-box ${t.root} ${className ?? ""}`}
		>
			{/* `py-2`, not `py-3`: the height is `min-h-14`'s to set. With `py-3` a
			 * 32px select plus the 1px rule came to 57px, a pixel taller than a
			 * title-only header beside it. */}
			{(title || meta) && (
				<header
					className={`flex min-h-14 ${metaBeside ? "" : "flex-wrap"} items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2 ${t.edge}`}
				>
					{title ? (
						<div className="min-w-0">
							<Title className="font-medium text-base">{title}</Title>
							{description && (
								<p className="text-pretty text-base-content/70 text-sm">
									{description}
								</p>
							)}
						</div>
					) : (
						<span />
					)}
					{meta}
				</header>
			)}
			{children}
			{footer && <div className={`border-t px-4 py-3 ${t.edge}`}>{footer}</div>}
		</section>
	);
}
