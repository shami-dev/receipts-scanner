import { type CSSProperties, useId } from "react";
import { useNavigate } from "react-router";
import type {
	TrendAverage,
	TrendAxisText,
	TrendBand,
	TrendSlot,
	TrendTick,
} from "~/lib/monthly-trend";

/**
 * "By month". One series, one colour: every column is `bg-primary`, at most
 * 44px wide, squared at the baseline. The in-progress month or quarter is
 * marked with a 45° hatch rather than a lighter fill — texture reads at any
 * alpha and survives a greyscale/colour-blind check, where a second shade of
 * the same blue would not.
 *
 * Every column prints its own figure above the bar — no hover needed. The
 * printed figure is `aria-hidden`; each slot's `<li>` carries the same
 * `Month · €` reading as plain (visually hidden) list text instead, so a
 * screen reader gets it without depending on focus, which is what stands in
 * for the table view this panel used to have.
 *
 * The plot, the band overlay and the label row share one CSS grid template, so
 * a column, its shading and its label cannot drift apart. A bucket's track is
 * `minmax(0,1fr)`. A folded run of empty months gets `minmax(2rem,0.6fr)`:
 * narrower than a column, since it stands for time with nothing in it. It
 * draws no bar, only a break mark across the baseline; its months are named
 * in visually hidden text for a screen reader, not printed.
 *
 * Behind the columns, the page's selected period is a `primary/10` band with a
 * bracket label; across them, a dashed line marks the average of the complete
 * buckets. Both are drawn as fractions of the top tick, which the caller makes
 * the chart's ceiling.
 */

// A token reference, not a colour literal — `--color-base-100` is the theme's.
const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

const NBSP = "\u00a0";

function gridTemplate(slots: TrendSlot[]): string {
	return slots
		.map((slot) =>
			slot.kind === "gap" ? "minmax(2rem,0.6fr)" : "minmax(0,1fr)",
		)
		.join(" ");
}

const slotWeight = (slot: TrendSlot) => (slot.kind === "gap" ? 0.6 : 1);

/**
 * Where the band's label sits across the band: centred over its bracket. A
 * narrow band near either end of the plot is narrower than its own label, and
 * centred there it would push the label past the panel, so it pins to the
 * band's outer edge instead. The label is about 70px: that is past the edge
 * when its centre is within the end 15% of a phone's ~230px plot, or the end
 * 10% of the 380px-or-wider plot from `sm`.
 *
 * The centre is measured in track weights (a fold is 0.6 of a column), which is
 * what the plot's `fr` tracks resolve to once no fold is held at its 2rem floor.
 */
export function bandLabelAlign(
	slots: TrendSlot[],
	band: Pick<TrendBand, "start" | "end">,
): string {
	const weights = slots.map(slotWeight);
	const total = weights.reduce((sum, w) => sum + w, 0);
	const before = weights.slice(0, band.start).reduce((sum, w) => sum + w, 0);
	const within = weights
		.slice(band.start, band.end + 1)
		.reduce((sum, w) => sum + w, 0);
	const centre = (before + within / 2) / total;
	if (centre < 0.1) return "left-1";
	if (centre > 0.9) return "right-1";
	if (centre < 0.15) return "left-1 sm:left-1/2 sm:-translate-x-1/2";
	if (centre > 0.85) {
		return "right-1 sm:right-auto sm:left-1/2 sm:-translate-x-1/2";
	}
	return "left-1/2 -translate-x-1/2";
}

interface ColumnChartProps {
	slots: TrendSlot[];
	ticks: TrendTick[];
	average: TrendAverage | null;
	band: TrendBand | null;
	/** Names the column list for assistive tech. */
	label: string;
	/** Fires with the slot's id on click or keyboard focus — sticky, since there is no leave/blur handler to revert it. */
	onActiveSlotChange?: (id: string | null) => void;
}

const pct = (fraction: number) =>
	`${Math.max(0, Math.min(1, fraction)) * 100}%`;

/** Click and keyboard-focus handlers shared by every slot's `<li>`. */
function slotActivation(
	id: string,
	onActiveSlotChange: ((id: string | null) => void) | undefined,
) {
	return {
		onClick: () => onActiveSlotChange?.(id),
		onFocus: () => onActiveSlotChange?.(id),
	};
}

export function ColumnChart({
	slots,
	ticks,
	average,
	band,
	label,
	onActiveSlotChange,
}: ColumnChartProps) {
	const averageId = useId();
	const navigate = useNavigate();
	const tracks: CSSProperties = { gridTemplateColumns: gridTemplate(slots) };
	// A phone's ~300px plot fits about six "NNN €" labels before they crowd
	// into each other; a denser chart hides them below `sm`, where the wider
	// plot has room. The sr-only reading still carries the figure either way.
	const valuesHiddenOnPhone = slots.length > 6;

	return (
		<div className="flex gap-2">
			{/* Tick labels. `mt-10` matches the plot's: the room above it is the
			 * band's label and bracket. */}
			<div aria-hidden="true" className="relative mt-10 h-44 w-14 shrink-0">
				{ticks.map((tick) => (
					<span
						key={tick.cents}
						className="absolute right-0 translate-y-1/2 whitespace-nowrap font-mono text-base-content/70 text-xs tabular-nums"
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
							className="absolute inset-x-0 -top-10 bottom-0 grid"
							style={tracks}
						>
							<div
								className="relative"
								style={{ gridColumn: `${band.start + 1} / ${band.end + 2}` }}
							>
								<span
									className={`absolute top-0 whitespace-nowrap text-base-content/70 text-xs ${bandLabelAlign(
										slots,
										band,
									)}`}
								>
									{band.label}
								</span>
								<div className="absolute inset-x-1 top-5 h-2 border-base-content/30 border-x border-t" />
								<div className="absolute inset-x-0 top-9 bottom-0 bg-primary/10" />
							</div>
						</div>
					)}

					<ol
						aria-label={label}
						aria-describedby={average ? averageId : undefined}
						className="relative grid h-full"
						style={tracks}
					>
						{slots.map((slot, i) => {
							const inBand = band !== null && i >= band.start && i <= band.end;
							const periodNote = inBand && (
								<span className="sr-only"> (your period)</span>
							);
							if (slot.kind === "gap") {
								return (
									<li
										key={slot.id}
										className="relative flex h-full min-w-0 items-end justify-center rounded-field"
									>
										{/* An axis break: two slanted strokes across the baseline
										 * where the empty months were taken out. */}
										<div
											aria-hidden="true"
											// `/60`: the lightest step that clears 3:1 on base-100 in both
											// themes (3.6:1 winter, 4.7:1 night); `/40` measured 2.2:1.
											className="h-3 w-2 translate-y-1/2 -skew-x-12 border-base-content/60 border-x"
										/>
										<span className="sr-only">
											{slot.title}: no receipts
											{periodNote}
										</span>
									</li>
								);
							}
							const receiptsHref = slot.receiptsHref;
							const receiptsNote = receiptsHref && (
								<>
									{" "}
									· {slot.receiptCount}{" "}
									{slot.receiptCount === 1 ? "receipt" : "receipts"}
								</>
							);
							return (
								<li
									key={slot.id}
									// biome-ignore lint/a11y/noNoninteractiveTabindex: focus is how a keyboard reader reaches this slot's reading, and Enter/Space navigates to its receipts
									tabIndex={0}
									// Only a slot with somewhere to link updates the sticky
									// selection below the chart — an empty month has nothing
									// to show there, and clicking or tabbing past it should
									// leave the last real selection standing, not blank it.
									{...(receiptsHref
										? slotActivation(slot.id, onActiveSlotChange)
										: {})}
									onKeyDown={(event) => {
										if (
											receiptsHref &&
											(event.key === "Enter" || event.key === " ")
										) {
											// A column is a `<li>`, not a `<Link>`, so Enter/Space
											// restores the direct keyboard equivalent a wrapping
											// `<Link>` used to give — clicking or tab-focusing alone
											// only picks up the link below the chart.
											event.preventDefault();
											navigate(receiptsHref);
										}
									}}
									className="focus-ring group relative flex h-full min-w-0 items-end justify-center rounded-field"
								>
									<span
										aria-hidden="true"
										className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-field bg-base-100 px-1 font-mono text-base-content/80 text-xs tabular-nums ${
											valuesHiddenOnPhone ? "hidden sm:block" : ""
										}`}
										style={{
											bottom: `calc(${pct(slot.heightFraction)} + 0.25rem)`,
										}}
									>
										{slot.compactValueText}
									</span>
									<div
										aria-hidden="true"
										className="w-[52%] max-w-11 rounded-t-(--radius-field) bg-primary transition-opacity group-hover:opacity-80 group-focus:opacity-80"
										style={{
											height: pct(slot.heightFraction),
											...(slot.inProgress ? HATCH : {}),
										}}
									/>
									<span className="sr-only">
										{slot.title}: {slot.valueText}
										{receiptsNote}
										{periodNote}
									</span>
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
								// `bottom-8`, not `bottom-1`: clears a same-height column's
								// own value label, which floats 0.25rem above its bar — right
								// where the average line sits when a bar happens to match it.
								className="absolute bottom-8 left-1 rounded-field bg-base-100 px-1 font-mono text-base-content/80 text-xs tabular-nums"
							>
								{average.label}
							</span>
							<span id={averageId} className="sr-only">
								{average.description}
							</span>
						</div>
					)}
				</div>

				{/* Which slots carry a label, and in what form, is the data's call
				 * (`axisTexts` in `monthly-trend.ts`): one form below `sm`, one from
				 * it. The row is a container because a fold's two month names only
				 * fit beside their neighbours in a plot of 32rem or more; the half
				 * panel at 1024px is 380px, and there the fold falls back on its
				 * initials. */}
				<div aria-hidden="true" className="@container mt-2 grid" style={tracks}>
					{slots.map((slot) => (
						<div key={slot.id} className="flex min-w-0 flex-col items-center">
							<AxisText text={slot.axis.narrow} className="flex sm:hidden" />
							<AxisText text={slot.axis.wide} className="hidden sm:flex" />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

/**
 * Sans: month, quarter and year are names here, not figures — mono is for the
 * numbers. Two 16px lines whether or not the slot is labelled, so the label row
 * is one height and the chart body stays 296px.
 */
function AxisText({
	text,
	className,
}: {
	text: TrendAxisText | null;
	className: string;
}) {
	return (
		<div className={`flex-col items-center ${className}`}>
			<span className="whitespace-nowrap text-xs leading-4">
				{text?.compact ? (
					<>
						<span className="hidden @min-[32rem]:inline">{text.label}</span>
						<span className="@min-[32rem]:hidden">{text.compact}</span>
					</>
				) : (
					(text?.label ?? NBSP)
				)}
			</span>
			<span className="whitespace-nowrap text-base-content/70 text-xs leading-4">
				{text?.year ?? NBSP}
			</span>
		</div>
	);
}
