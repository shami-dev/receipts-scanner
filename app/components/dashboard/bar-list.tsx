import { MetricBar, type MetricBarTone } from "./metric-bar";

export interface BarListRow {
	id: string;
	label: string;
	/** Preformatted — the row's direct label, right-aligned in mono. */
	amount: string;
	/** Drives the bar width; units are the caller's (cents, ratio, count). */
	value: number;
	/** Optional line under the bar. */
	meta?: string;
	tone?: MetricBarTone;
	/** Dim + italicise the label — the grouped "Independent / other" tail. */
	muted?: boolean;
}

interface BarListProps {
	rows: BarListRow[];
	/**
	 * `max` (default): the widest row fills the bar — a ranking, with coverage
	 * stated in the footer, so the bar is not a claim about the whole.
	 * `total`: each bar is the row's share of the row sum.
	 * `ratio`: `value` is already the fraction (0–1) — for the Mirror, where the
	 * bar is a concentration share, not a magnitude ranked against its peers.
	 */
	scale?: "max" | "total" | "ratio";
	/** When set, each row is a button that calls this with the row id. */
	onSelect?: (id: string) => void;
}

export function BarList({ rows, scale = "max", onSelect }: BarListProps) {
	const denom =
		scale === "ratio"
			? 1
			: scale === "total"
				? rows.reduce((sum, r) => sum + Math.max(0, r.value), 0)
				: Math.max(...rows.map((r) => r.value), 0);

	return (
		<ul className="flex flex-col gap-3">
			{rows.map((row) => {
				const fraction = denom > 0 ? row.value / denom : 0;
				const inner = (
					<>
						<div className="flex items-baseline justify-between gap-4">
							<span
								className={`min-w-0 truncate text-base${row.muted ? " text-base-content/55 italic" : ""}`}
							>
								{row.label}
							</span>
							<span className="shrink-0 font-mono text-base-content/70 text-sm">
								{row.amount}
							</span>
						</div>
						<MetricBar
							fraction={fraction}
							tone={row.tone ?? (row.muted ? "muted" : "primary")}
						/>
						{row.meta && (
							<span className="text-xs text-base-content/55">{row.meta}</span>
						)}
					</>
				);

				return (
					<li key={row.id}>
						{onSelect ? (
							<button
								type="button"
								onClick={() => onSelect(row.id)}
								className="-mx-2 flex w-full flex-col gap-1.5 rounded-field px-2 py-1.5 text-left transition-colors hover:bg-base-200"
							>
								{inner}
							</button>
						) : (
							<div className="flex flex-col gap-1.5">{inner}</div>
						)}
					</li>
				);
			})}
		</ul>
	);
}
