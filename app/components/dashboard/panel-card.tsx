import type { ReactNode } from "react";

/**
 * The section shell every Flow C dashboard panel is built from: a flat
 * `rounded-box` ground, an optional header row (title left, meta right) and an
 * optional footer row, both divided by a hairline and padded to match the
 * panel's `emphasis`.
 *
 * The body between them is the caller's — `PanelCard` sets no padding there, so
 * a caller's own `px-*`/`py-*` should track the `emphasis` it passes.
 *
 * This is not `~/components/ui/panel` (Flow A): that one carries a `warning`
 * tint the dashboard never uses, and the dashboard needs a `primary` tint (the
 * "one thing worth knowing" card is the page's single emphasised element) plus
 * `dashed` (its locked variant) and `deferred` (the "not built yet" panel) —
 * tones that would be dead weight in the upload flow.
 */
export type PanelCardTone = "neutral" | "primary" | "dashed" | "deferred";

const TONE: Record<PanelCardTone, { root: string; edge: string }> = {
	neutral: { root: "border border-base-300", edge: "border-base-300" },
	primary: {
		root: "border border-primary/40 bg-primary/10",
		edge: "border-primary/25",
	},
	dashed: {
		root: "border border-base-300 border-dashed bg-base-200/40",
		edge: "border-base-300",
	},
	deferred: {
		root: "border border-base-content/25 bg-base-200/70",
		edge: "border-base-content/15",
	},
};

/**
 * How much of the page's attention a panel is asking for. Orthogonal to `tone`:
 * `tone` says what a panel *is* (neutral, the emphasised insight, locked, not
 * built), `emphasis` says how loudly it says it.
 *
 * The dashboard used to render six identical `neutral` panels stacked in one
 * column, so nothing signalled which to read first. Colour is deliberately not
 * that signal here — the brand hues stay out of panel encoding, and the
 * `--spend-*` ramp is ordinal, so per-panel hues would read as ranking rather
 * than identity. So the levers are ground, density and title size instead:
 *
 * - `lead`     raised, roomy, 19px title — the panels the page is *for*.
 * - `standard` raised, default — the unchanged baseline.
 * - `quiet`    recessed onto `base-200/50` with no outer border and tighter
 *              rows — supporting detail that should recede until looked at.
 *
 * Ground is only emphasis's to set when `tone` is `neutral`; a tinted tone owns
 * its own background and border, and emphasis then affects density alone. So
 * `quiet` on a non-neutral tone is still bordered and tinted — it just gets the
 * tighter rows, which is rarely what you want. Pair `quiet` with `neutral`.
 */
export type PanelCardEmphasis = "lead" | "standard" | "quiet";

const EMPHASIS: Record<
	PanelCardEmphasis,
	{ neutralRoot?: string; pad: string; title: string }
> = {
	lead: { pad: "px-5 py-4", title: "font-medium text-lg" },
	standard: { pad: "px-5 py-3.5", title: "font-medium text-base" },
	quiet: {
		neutralRoot: "bg-base-200/50",
		pad: "px-4 py-3",
		title: "font-medium text-base",
	},
};

interface PanelCardProps {
	tone?: PanelCardTone;
	/** Reading weight — see `PanelCardEmphasis`. Defaults to `standard`. */
	emphasis?: PanelCardEmphasis;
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
	emphasis = "standard",
	title,
	meta,
	footer,
	className,
	children,
}: PanelCardProps) {
	const t = TONE[tone];
	const e = EMPHASIS[emphasis];
	const root = tone === "neutral" && e.neutralRoot ? e.neutralRoot : t.root;
	return (
		<section
			className={`rounded-box ${root}${className ? ` ${className}` : ""}`}
		>
			{(title || meta) && (
				<header
					className={`flex flex-wrap items-baseline justify-between gap-4 border-b ${e.pad} ${t.edge}`}
				>
					{title ? <h3 className={e.title}>{title}</h3> : <span />}
					{meta}
				</header>
			)}
			{children}
			{footer && <div className={`border-t ${e.pad} ${t.edge}`}>{footer}</div>}
		</section>
	);
}
