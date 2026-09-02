import type { CSSProperties } from "react";

/**
 * The monthly-spend chart. One series, one colour: every column is `bg-primary`
 * at 3.50:1. The in-progress month is marked with a 45° hatch, not a weaker
 * tint — no alpha of primary clears 3:1 on this surface, so a "muted" fill would
 * be unreadable. Only the tallest and the current column are direct-labelled;
 * the rest answer on hover, on keyboard focus, and in the route's table view.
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
	/** Shown above the column — only pass it for the max and current columns. */
	topLabel?: string;
	inProgress?: boolean;
	/** Hover / keyboard-focus tooltip. */
	tip?: string;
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
					// Focusable only when it has a tooltip to reveal — keyboard parity
					// with hover. The route's table view is the full non-pointer relief.
					tabIndex={column.tip ? 0 : undefined}
					className="group relative flex h-full min-w-0 flex-1 flex-col items-center gap-2"
				>
					<span
						className={`whitespace-nowrap text-xs text-base-content/70${column.topLabel ? " font-medium" : ""}`}
					>
						{column.topLabel ?? " "}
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
					<span className="whitespace-nowrap font-mono text-xs text-base-content/55">
						{column.label}
					</span>
					{column.tip && (
						<span className="pointer-events-none absolute -top-1 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-field bg-base-content px-2 py-1 font-mono text-xs text-base-100 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
							{column.tip}
						</span>
					)}
				</div>
			))}
		</div>
	);
}
