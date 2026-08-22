import type { CSSProperties, ReactNode } from "react";
import { formatCurrency } from "~/lib/format";

/**
 * Bar fills, expressed in daisyUI semantic tokens so they follow the active
 * theme instead of being pinned to a light-mode pastel palette.
 */
const BAR_COLORS = [
	"bg-primary/40",
	"bg-secondary/40",
	"bg-accent/40",
	"bg-info/40",
	"bg-success/40",
	"bg-warning/40",
	"bg-error/40",
	"bg-primary/20",
	"bg-accent/20",
];

export interface SpendingRow {
	id: string;
	name: string;
	totalCents: number;
}

interface SpendingBreakdownProps<Row extends SpendingRow> {
	title: string;
	items: Row[];
	emptyMessage?: string;
	/** Optional extra line rendered under a row's bar. */
	renderMeta?: (row: Row) => ReactNode;
}

export function SpendingBreakdown<Row extends SpendingRow>({
	title,
	items,
	emptyMessage = "No spending data in this period.",
	renderMeta,
}: SpendingBreakdownProps<Row>) {
	if (items.length === 0) {
		return <p className="text-base-content/70">{emptyMessage}</p>;
	}

	const sorted = [...items].sort((a, b) => b.totalCents - a.totalCents);
	const totalCents = sorted.reduce((sum, row) => sum + row.totalCents, 0);

	return (
		<div className="max-w-[520px] rounded-2xl border border-base-300 bg-base-100 px-5 pt-4 pb-5">
			<div className="mb-2 flex justify-between font-bold text-base-content">
				<span>{title}</span>
				<span>Total Spending</span>
			</div>
			<hr className="mb-3 border-base-300" />

			{sorted.map((row, index) => {
				const pct =
					totalCents > 0 ? Math.round((row.totalCents / totalCents) * 100) : 0;
				// One custom property drives both the fill width and the label offset.
				const rowStyle = { "--pct": `${pct}%` } as CSSProperties;

				return (
					<div key={row.id} className="mb-4 last:mb-0" style={rowStyle}>
						<div className="mb-1 flex justify-between font-medium text-base-content">
							<span>{row.name}</span>
							<span>{formatCurrency(row.totalCents)}</span>
						</div>

						<div
							className="relative flex h-8 items-center overflow-hidden rounded-lg border border-base-300 bg-base-200"
							role="progressbar"
							aria-label={`${row.name} share of total spending`}
							aria-valuenow={pct}
							aria-valuemin={0}
							aria-valuemax={100}
						>
							<div
								className={`absolute inset-y-[3px] left-[3px] w-[calc(var(--pct)_-_3px)] rounded-md transition-[width] duration-[600ms] ease-in-out ${
									pct > 0 ? "min-w-6" : "min-w-0"
								} ${BAR_COLORS[index % BAR_COLORS.length]}`}
							/>
							<span className="absolute left-[calc(var(--pct)_+_0.35rem)] whitespace-nowrap text-xs text-base-content/60">
								{pct}%
							</span>
						</div>

						{renderMeta ? (
							<p className="mt-1 text-sm text-base-content/70">
								{renderMeta(row)}
							</p>
						) : null}
					</div>
				);
			})}
		</div>
	);
}
