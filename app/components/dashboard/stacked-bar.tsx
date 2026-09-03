import { BAR_TRACK } from "./metric-bar";

/**
 * The dashboard's one two-part mark — "Groceries vs the rest". The bar itself is
 * exactly that: the first segment (Groceries) against the sum of every other
 * bucket, split by a 2px surface gap. Nord has no categorical palette that holds
 * four adjacent series apart, so the bar does not try to — it uses the two ends
 * of the `--spend` ramp (`--spend-1` vs `--spend-4`, see `docs/design-tokens.md`),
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
	const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);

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

export function StackedBarLegend({ segments }: { segments: StackedSegment[] }) {
	return (
		<ul className="flex flex-col gap-2.5">
			{segments.map((segment, i) => (
				<li key={segment.id} className="flex items-center gap-3">
					<span
						className="h-2.5 w-2.5 shrink-0 rounded-full"
						style={{ background: i === 0 ? GROCERIES_VAR : REST_VAR }}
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
