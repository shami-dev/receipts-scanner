import { BAR_TRACK } from "./metric-bar";

/**
 * The dashboard's one two-part mark — "Groceries vs the rest". The bar itself is
 * exactly that: the first segment (Groceries) against the sum of every other
 * bucket, split by a 2px surface gap. Series identity is deliberately kept off
 * hue here, so the bar does not try to hold four adjacent colours apart — it
 * uses the two ends of the `--spend` ordinal ramp (`--spend-1` vs `--spend-4`,
 * see `docs/design-tokens.md`),
 * which are maximally separated. The per-bucket breakdown lives in the legend.
 */
const GROCERIES_VAR = "var(--spend-1)";
const REST_VAR = "var(--spend-4)";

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
	/** In relevance order — the first is Groceries, the rest collapse together. */
	segments: StackedSegment[];
	className?: string;
}

export function StackedBar({ segments, className }: StackedBarProps) {
	const [groceries, ...rest] = segments;
	if (!groceries) return null;

	const groceriesValue = Math.max(0, groceries.value);
	const restValue = rest.reduce((sum, s) => sum + Math.max(0, s.value), 0);
	const total = groceriesValue + restValue;
	if (total === 0) return null;

	const pct = (v: number) => (v / total) * 100;

	return (
		<div
			className={`flex gap-0.5 ${BAR_TRACK}${className ? ` ${className}` : ""}`}
		>
			<div
				className="h-2.5"
				style={{ width: `${pct(groceriesValue)}%`, background: GROCERIES_VAR }}
			/>
			<div
				className="h-2.5"
				style={{ width: `${pct(restValue)}%`, background: REST_VAR }}
			/>
		</div>
	);
}

/**
 * All four buckets, but only Groceries wears the bar's dot — the other three are
 * indented under it as the make-up of the bar's second part, so the legend keys
 * the two-part bar without three identical swatches implying three series.
 */
export function StackedBarLegend({ segments }: { segments: StackedSegment[] }) {
	return (
		<ul className="flex flex-col gap-2.5">
			{segments.map((segment, i) => (
				<li
					key={segment.id}
					className={`flex items-center gap-3${i === 0 ? "" : " pl-[1.375rem]"}`}
				>
					{i === 0 && (
						<span
							className="h-2.5 w-2.5 shrink-0 rounded-full"
							style={{ background: GROCERIES_VAR }}
						/>
					)}
					<span
						className={
							i === 0 ? "grow text-base" : "grow text-base text-base-content/80"
						}
					>
						{segment.label}
					</span>
					<span className="font-mono text-base-content/70 text-sm">
						{segment.amount}
					</span>
					<span className="w-12 text-right font-mono text-base-content/70 text-sm">
						{segment.percent}
					</span>
				</li>
			))}
		</ul>
	);
}
