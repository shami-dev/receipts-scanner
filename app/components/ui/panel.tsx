import type { ReactNode } from "react";

/**
 * The shape that recurs seven times across Flow A's five states, and again in
 * Flow B's reconciliation cue: `rounded-box border` + an optional header row
 * (title left, meta right) + a body (free content, or a `divide-y` list) + an
 * optional footer row.
 *
 * Flow A has no alert anywhere — quota and nothing-to-scan are full sections —
 * so this is the panel that replaces a generic Alert. `warning` is the
 * `border-warning/40 bg-warning/10` treatment shared by the unfinished-reviews
 * and quota panels; `muted` is the quiet `bg-wash` framing, with the inputs'
 * own 20% border — `bg-base-200/50` sank below night's base-100 panel.
 */
type PanelTone = "neutral" | "warning" | "error" | "muted";

const TONE: Record<PanelTone, { root: string; edge: string; divide: string }> =
	{
		neutral: {
			root: "border-hairline",
			edge: "border-hairline",
			divide: "divide-hairline-soft",
		},
		warning: {
			root: "border-warning/40 bg-warning/10",
			edge: "border-warning/25",
			divide: "divide-warning/20",
		},
		error: {
			root: "border-error/40 bg-error/10",
			edge: "border-error/25",
			divide: "divide-error/20",
		},
		muted: {
			root: "border-base-content/20 bg-wash",
			edge: "border-base-content/20",
			divide: "divide-hairline-soft",
		},
	};

interface PanelProps {
	tone?: PanelTone;
	/** Left side of the header row. Omit both title and meta for no header. */
	title?: ReactNode;
	/** Right side of the header row. */
	meta?: ReactNode;
	/** Rendered in a bordered footer row when present. */
	footer?: ReactNode;
	/** Wrap the body in a `<ul className="divide-y">` — pass `<li>` children. */
	divided?: boolean;
	className?: string;
	children: ReactNode;
}

export function Panel({
	tone = "neutral",
	title,
	meta,
	footer,
	divided,
	className,
	children,
}: PanelProps) {
	const t = TONE[tone];
	return (
		<section className={`rounded-box border ${t.root} ${className ?? ""}`}>
			{(title || meta) && (
				<header
					className={`flex items-baseline justify-between gap-4 flex-wrap border-b px-5 py-4 ${t.edge}`}
				>
					{title && <h3 className="font-medium text-base">{title}</h3>}
					{meta && <span className="text-xs text-base-content/70">{meta}</span>}
				</header>
			)}
			{divided ? (
				<ul className={`divide-y ${t.divide}`}>{children}</ul>
			) : (
				children
			)}
			{footer && <div className={`border-t px-5 py-4 ${t.edge}`}>{footer}</div>}
		</section>
	);
}
