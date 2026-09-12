import type { ReactNode } from "react";

/**
 * Where a column's tooltip sits across it. The tooltip is wider than a column
 * once there are more than a few, so the two columns at each end align it to
 * their outer edge instead of centring it, and it never spills past the panel.
 * Up to three columns, each is wide enough to centre over — an end column's
 * tooltip anchored to its edge would sit visibly off its bar.
 */
export function tooltipAlign(index: number, count: number): string {
	if (count > 3 && index < 2) return "left-0";
	if (count > 3 && index >= count - 2) return "right-0";
	return "left-1/2 -translate-x-1/2";
}

/**
 * `tooltipAlign` for a chart that is also drawn at phone width. A phone's plot
 * is about 230px with only the panel's 20px padding to its right, and a tooltip
 * can be 170px, so there every slot centred in the right third pins its tooltip
 * to its right edge. From `sm` the plot is 380px or more: the slots in each
 * end fifth pin and the rest centre, and up to three slots all centre, as in
 * `tooltipAlign` — pinned over a wide column, a tooltip sits off its bar.
 */
export function responsiveTooltipAlign(index: number, count: number): string {
	const centre = (index + 0.5) / count;
	if (count > 3 && centre < 0.2) return "left-0";
	if (count > 3 && centre > 0.8) return "right-0";
	if (centre > 0.65) {
		return "right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2";
	}
	return "left-1/2 -translate-x-1/2";
}

interface ChartTooltipProps {
	/** The column's position and the column count — see `tooltipAlign`. */
	index: number;
	count: number;
	/** Alignment classes from another policy, like `responsiveTooltipAlign`. */
	align?: string;
	/** A CSS length from the baseline to the top of the bar: `42%`, `max(2px, 42%)`. */
	markBottom: string;
	/** The small heading — `August 2026`, `Dairy & Eggs`. */
	title: string;
	/** The figure, formatted. Omitted where there is none — a folded gap. */
	value?: string;
	/** Appended inside the box — screen-reader-only context, say. */
	children?: ReactNode;
}

/**
 * The hover and focus readout the dashboard's column charts share: an
 * inverted-ink box above a column, and a diamond pointing down at its bar.
 *
 * Render it inside the column's `group` — the focusable `li` — in a `relative`
 * box whose bottom edge is the chart's baseline. It is always in the DOM,
 * faded rather than hidden, so the text a pointer gets on hover reaches the
 * keyboard on focus and a screen reader as plain list text.
 */
export function ChartTooltip({
	index,
	count,
	align,
	markBottom,
	title,
	value,
	children,
}: ChartTooltipProps) {
	return (
		<>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute left-1/2 z-10 size-2 -translate-x-1/2 rotate-45 bg-base-content opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100"
				style={{ bottom: `calc(${markBottom} + 0.25rem)` }}
			/>
			<div
				// Inverted ink rather than `neutral`: night's `neutral` is the same
				// dark as its panel, and the tooltip vanished.
				className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-field bg-base-content px-3 py-2 text-base-100 opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100 ${align ?? tooltipAlign(index, count)}`}
				style={{ bottom: `calc(${markBottom} + 0.5rem)` }}
			>
				<span className="block text-base-100/80 text-xs">{title}</span>
				{value !== undefined && (
					<span className="block font-medium font-mono text-sm tabular-nums">
						{value}
					</span>
				)}
				{children}
			</div>
		</>
	);
}
