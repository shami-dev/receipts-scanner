import { BAR_TRACK } from "./metric-bar";

/**
 * The dashboard's one multi-series mark — "Groceries vs the rest". Segments are
 * total-relative and separated by a 2px surface gap, never a border.
 *
 * Colour is the `--spend-1..4` ordinal ramp (see `docs/design-tokens.md`):
 * Nord has no categorical palette, so the four buckets take an ordered ramp on
 * primary's hue. Order is relevance — Groceries first, each next bucket further
 * from it — so a caller must pass segments already in that order.
 */
const SPEND_VARS = [
	"var(--spend-1)",
	"var(--spend-2)",
	"var(--spend-3)",
	"var(--spend-4)",
] as const;

export interface StackedSegment {
	id: string;
	label: string;
	/** Drives width; the caller's units. */
	value: number;
	/** Preformatted, for the legend. */
	amount: string;
	/** Preformatted percent, for the legend. */
	percent: string;
}

interface StackedBarProps {
	/** Up to 4, in relevance order. Extra segments are ignored — the ramp has 4. */
	segments: StackedSegment[];
	className?: string;
}

export function StackedBar({ segments, className }: StackedBarProps) {
	const shown = segments.slice(0, SPEND_VARS.length);
	const total = shown.reduce((sum, s) => sum + Math.max(0, s.value), 0);
	return (
		<div
			className={`flex gap-0.5 ${BAR_TRACK}${className ? ` ${className}` : ""}`}
		>
			{shown.map((segment, i) => (
				<div
					key={segment.id}
					className="h-2.5"
					style={{
						width: `${total > 0 ? (segment.value / total) * 100 : 0}%`,
						background: SPEND_VARS[i],
					}}
				/>
			))}
		</div>
	);
}

export function StackedBarLegend({ segments }: { segments: StackedSegment[] }) {
	return (
		<ul className="flex flex-col gap-2.5">
			{segments.slice(0, SPEND_VARS.length).map((segment, i) => (
				<li key={segment.id} className="flex items-center gap-3">
					<span
						className="h-2.5 w-2.5 shrink-0 rounded-full"
						style={{ background: SPEND_VARS[i] }}
					/>
					<span className="grow text-base">{segment.label}</span>
					<span className="font-mono text-base-content/70 text-sm">
						{segment.amount}
					</span>
					<span className="w-12 text-right font-mono text-base-content/45 text-sm">
						{segment.percent}
					</span>
				</li>
			))}
		</ul>
	);
}
