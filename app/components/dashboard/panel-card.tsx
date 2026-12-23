import type { ReactNode } from "react";

/**
 * The section shell every Flow C dashboard panel is built from: a flat
 * `rounded-box` ground, an optional header row (title left, meta right) and an
 * optional footer row, both divided by a hairline.
 *
 * Every panel reads at one weight — a 16px `h2` under the page's `h1` — so in
 * the dashboard's 2×2 grid no panel is set up as a footnote to its neighbour.
 * The header is `min-h-14` (56px) whether it holds a bare title or a 32px
 * `select-sm`, so the header rules of two panels side by side sit on one line.
 *
 * The body between header and footer is the caller's — `PanelCard` sets no
 * padding there. Dashboard bodies match `insetX`, the header's own inset (`px-4`
 * by default), so a panel's title and its content start at one x. By category
 * is the one panel narrower on mobile (`insetX="px-3 sm:px-4"`) — its own body
 * wrapper matches it. The `<section>` is a flex column so the body can grow
 * when a grid row stretches the panel, which is what `PanelEmpty` relies on.
 *
 * This is not `~/components/ui/panel` (Flow A): that one carries a `warning`
 * tint the dashboard never uses, and the dashboard needs a `primary` tint (the
 * "one thing worth knowing" card is the page's single emphasised element) plus
 * `dashed` (its locked variant) and `deferred` (the "not built yet" panel) —
 * tones that would be dead weight in the upload flow.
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
	/** The header's and footer's horizontal inset. The caller's body must match
	 *  it — `PanelCard` has no way to enforce that itself. Defaults to `px-4`,
	 *  every panel but By category. */
	insetX?: string;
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
	insetX = "px-4",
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
					className={`flex min-h-14 ${metaBeside ? "" : "flex-wrap"} items-center justify-between gap-x-4 gap-y-2 border-b py-2 ${insetX} ${t.edge}`}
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
			{footer && (
				<div className={`border-t py-3 ${insetX} ${t.edge}`}>{footer}</div>
			)}
		</section>
	);
}

/**
 * A panel's body when the period gives it nothing to show. Every dashboard
 * panel renders its empty case through this — and drops its meta — so an empty
 * period shows frames of one size rather than four different collapses: the
 * header is always 56px, and `flex-1` grows this body to match a taller
 * neighbour in the same grid row.
 *
 * `min-h-74` (296px) is the By month chart body's height — `py-5`, the band's
 * `mt-10`, the `h-44` plot, `mt-2` and two 16px label lines — which is the same
 * at every width and slot count. By month can still have a body in a period
 * with no receipts, since its window looks back past the period's end — twelve
 * months, or only as far as the first receipt on a newer account — so any
 * shorter floor would make the grid's two rows two sizes. By category's bars
 * run a little short of it at their own body padding; the row's stretch
 * (above) closes the gap beside an empty By subcategory.
 */
export function PanelEmpty({
	insetX = "px-4",
	children,
}: {
	/** Must match the panel's own `insetX`, same reasoning as `PanelCard`'s. */
	insetX?: string;
	children: ReactNode;
}) {
	return (
		<p
			className={`flex min-h-74 flex-1 items-center justify-center py-4 text-center text-base text-base-content/70 ${insetX}`}
		>
			{children}
		</p>
	);
}
