import { type CSSProperties, useId } from "react";

/**
 * "By month". One series, one colour: every column is `bg-primary`, at most
 * 44px wide, squared at the baseline. The in-progress month is marked with
 * a 45° hatch rather than a lighter fill — texture reads at any alpha and
 * survives a greyscale/colour-blind check, where a second shade of the same
 * blue would not.
 *
 * No column carries its value: the round-euro gridlines give the scale, and the
 * exact figure is one hover away. Each column is a focusable list item whose
 * tooltip is always in the DOM (faded, not hidden), so the same `Month · €`
 * readout reaches the keyboard on focus and a screen reader as plain list
 * text — which is what stands in for the table view this panel used to have.
 *
 * Behind the columns, the page's selected period is a `primary/10` band with a
 * bracket label; across them, a dashed line marks the average of the complete
 * months. Both are drawn as fractions of the top tick, which the caller makes
 * the chart's ceiling.
 */

// A token reference, not a colour literal — `--color-base-100` is the theme's.
const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

export interface ColumnChartColumn {
	id: string;
	/** Short month name under the column — `Aug`. Its first letter below `sm`. */
	label: string;
	/** Printed under the month label — the first column and every January. */
	yearLabel?: string;
	/** The tooltip's heading — `August 2026`. */
	title: string;
	/** The tooltip's figure, formatted. */
	valueText: string;
	/** 0–1 of the chart's ceiling (the top tick). The caller computes it. */
	heightFraction: number;
	inProgress?: boolean;
}

export interface ColumnChartTick {
	cents: number;
	label: string;
	/** 0–1 of the chart's ceiling; the last tick is 1. */
	fraction: number;
}

/** A horizontal reference line across the columns — the average. */
export interface ColumnChartReference {
	cents: number;
	/** Drawn on the line — `avg 313 €`. */
	label: string;
	/** Read to a screen reader in place of the line. */
	description: string;
	fraction: number;
}

/** A shaded run of columns, `start`–`end` inclusive. */
export interface ColumnChartBand {
	start: number;
	end: number;
	label: string;
}

interface ColumnChartProps {
	columns: ColumnChartColumn[];
	ticks: ColumnChartTick[];
	average: ColumnChartReference | null;
	band: ColumnChartBand | null;
	/** Names the column list for assistive tech. */
	label: string;
}

const pct = (fraction: number) =>
	`${Math.max(0, Math.min(1, fraction)) * 100}%`;

export function ColumnChart({
	columns,
	ticks,
	average,
	band,
	label,
}: ColumnChartProps) {
	const count = columns.length;
	const averageId = useId();

	return (
		<div className="flex gap-2">
			{/* Tick labels. `mt-10` matches the plot's: the room above it is the
			 * band's label and bracket. */}
			<div aria-hidden="true" className="relative mt-10 h-44 w-10 shrink-0">
				{ticks.map((tick) => (
					<span
						key={tick.cents}
						className="absolute right-0 translate-y-1/2 whitespace-nowrap font-mono text-2xs text-base-content/70 tabular-nums"
						style={{ bottom: pct(tick.fraction) }}
					>
						{tick.label}
					</span>
				))}
			</div>

			<div className="min-w-0 flex-1">
				<div className="relative mt-10 h-44">
					{ticks.map((tick) => (
						<div
							key={tick.cents}
							aria-hidden="true"
							className={`absolute inset-x-0 border-t ${
								tick.cents === 0 ? "border-hairline" : "border-hairline-soft"
							}`}
							style={{ bottom: pct(tick.fraction) }}
						/>
					))}

					{band && (
						<div
							aria-hidden="true"
							className="absolute -top-10 bottom-0"
							style={{
								left: pct(band.start / count),
								width: pct((band.end - band.start + 1) / count),
							}}
						>
							{/* Left-aligned, as drawn — except a one- or two-column band at
							 * the right edge, which on a phone is narrower than its own
							 * label and would push it past the panel. */}
							<span
								className={`absolute top-0 whitespace-nowrap text-base-content/70 text-xs ${
									band.end - band.start < 2 && band.start >= count - 3
										? "right-1.5"
										: "left-1.5"
								}`}
							>
								{band.label}
							</span>
							<div className="absolute inset-x-1 top-5 h-1.5 border-base-content/30 border-x border-t" />
							<div className="absolute inset-x-0 top-9 bottom-0 bg-primary/10" />
						</div>
					)}

					<ol
						aria-label={label}
						aria-describedby={average ? averageId : undefined}
						className="relative flex h-full"
					>
						{columns.map((column, i) => {
							const inBand = band !== null && i >= band.start && i <= band.end;
							// The tooltip is wider than a phone's column: the two at each
							// end align to their outer edge instead of centring, so it
							// never spills past the panel.
							const align =
								i < 2
									? "left-0"
									: i >= count - 2
										? "right-0"
										: "left-1/2 -translate-x-1/2";
							return (
								<li
									key={column.id}
									// biome-ignore lint/a11y/noNoninteractiveTabindex: focus is how a keyboard reader gets the value the hover tooltip shows
									tabIndex={0}
									className="group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-field outline-none focus-visible:outline-2 focus-visible:outline-base-content/40 focus-visible:outline-offset-2"
								>
									<div
										aria-hidden="true"
										className="w-[52%] max-w-11 rounded-t-(--radius-field) bg-primary transition-opacity group-hover:opacity-80 group-focus:opacity-80"
										style={{
											height: pct(column.heightFraction),
											...(column.inProgress ? HATCH : {}),
										}}
									/>
									<div
										aria-hidden="true"
										className="pointer-events-none absolute left-1/2 z-10 size-2 -translate-x-1/2 rotate-45 bg-base-content opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100"
										style={{
											bottom: `calc(${pct(column.heightFraction)} + 0.25rem)`,
										}}
									/>
									<div
										// Inverted ink rather than `neutral`: night's `neutral` is
										// the same dark as its panel, and the tooltip vanished.
										className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-field bg-base-content px-2.5 py-1.5 text-base-100 opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100 ${align}`}
										style={{
											bottom: `calc(${pct(column.heightFraction)} + 0.5rem)`,
										}}
									>
										<span className="block text-2xs text-base-100/80">
											{column.title}
										</span>
										<span className="block font-medium font-mono text-sm tabular-nums">
											{column.valueText}
										</span>
										{inBand && <span className="sr-only"> (your period)</span>}
									</div>
								</li>
							);
						})}
					</ol>

					{average && (
						<div
							className="pointer-events-none absolute inset-x-0 border-base-content/50 border-t border-dashed"
							style={{ bottom: pct(average.fraction) }}
						>
							<span
								aria-hidden="true"
								className="absolute bottom-1 left-1 rounded-field bg-base-100 px-1 font-mono text-2xs text-base-content/80 tabular-nums"
							>
								{average.label}
							</span>
							<span id={averageId} className="sr-only">
								{average.description}
							</span>
						</div>
					)}
				</div>

				<div aria-hidden="true" className="mt-2 flex">
					{columns.map((column) => (
						<div
							key={column.id}
							className="flex min-w-0 flex-1 flex-col items-center font-mono leading-tight"
						>
							<span className="whitespace-nowrap text-2xs text-base-content/70 sm:text-xs">
								<span className="sm:hidden">{column.label.charAt(0)}</span>
								<span className="hidden sm:inline">{column.label}</span>
							</span>
							<span className="whitespace-nowrap text-2xs text-base-content/50">
								{column.yearLabel ?? " "}
							</span>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
