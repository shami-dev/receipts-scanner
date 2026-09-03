import type { CSSProperties } from "react";

/**
 * The monthly-spend chart. One series, one colour: every column is `bg-primary`.
 * The in-progress month is marked with a 45° hatch rather than a lighter fill —
 * texture reads at any alpha and survives a greyscale/colour-blind check, where a
 * second shade of the same blue would not. From `md` up every column carries its
 * value above it; the tallest and the current month are drawn at full weight, the
 * rest muted, so the shape reads first and no figure needs a hover to surface.
 * Below `md` there is no room for twelve of those — the bars stand alone and the
 * route's table view, which also holds the per-month receipt counts, is the way
 * to the figures.
 */

// A token reference, not a colour literal — `--color-base-100` is the theme's.
const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

export interface ColumnChartColumn {
	id: string;
	label: string;
	/** 0–1, relative to the tallest column. The caller computes it. */
	heightFraction: number;
	/** The formatted value, shown above the column. Omit for a zero month, where
	 *  it would float above an absent bar. */
	valueLabel?: string;
	/** Draw the value at full weight — the tallest and the in-progress column. */
	emphasis?: boolean;
	inProgress?: boolean;
}

interface ColumnChartProps {
	columns: ColumnChartColumn[];
}

export function ColumnChart({ columns }: ColumnChartProps) {
	return (
		<div className="flex h-48 items-end gap-2">
			{columns.map((column) => (
				<div
					key={column.id}
					className="flex h-full min-w-0 flex-1 flex-col items-center gap-2"
				>
					{/* The per-column value needs room a phone doesn't have for 12
					    of them — below `md` the bars stand alone and the table view
					    carries the figures. */}
					<span
						className={`hidden whitespace-nowrap text-xs md:block ${
							column.emphasis
								? "font-medium text-base-content"
								: "text-base-content/70"
						}`}
					>
						{column.valueLabel ?? " "}
					</span>
					<div className="flex w-full flex-1 items-end">
						<div
							className="w-full rounded-field bg-primary"
							style={{
								height: `${Math.max(0, Math.min(1, column.heightFraction)) * 100}%`,
								...(column.inProgress ? HATCH : {}),
							}}
						/>
					</div>
					<span className="whitespace-nowrap font-mono text-xs text-base-content/70">
						{column.label}
						{column.inProgress && (
							<span className="sr-only"> (in progress)</span>
						)}
					</span>
				</div>
			))}
		</div>
	);
}
