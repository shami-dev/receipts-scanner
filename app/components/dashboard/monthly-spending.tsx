import type { CSSProperties } from "react";
import { ChartTooltip } from "~/components/dashboard/chart-tooltip";
import { ListSection } from "~/components/ui/list-section";
import { describeCount } from "~/lib/format";
import type { ComparisonTick, MonthlyColumns } from "~/lib/period-comparison";

/** A -45° hatch over the running month, so "to date" doesn't rest on colour alone. */
const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(-45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

const pct = (fraction: number) =>
	`${Math.max(0, Math.min(1, fraction)) * 100}%`;

/**
 * Last 6 months' "Monthly spending": one column per calendar month, oldest on
 * the left, over a scale. The month still running is hatched and labelled "to
 * date", so a month that has barely started doesn't read as a drop. A month
 * with no receipts keeps its slot and its label, with no column and no printed
 * figure.
 *
 * Six columns leave about 40px each on a phone — too narrow for an exact
 * figure — so hovering or focusing (tapping, on a phone) a column shows its
 * total and receipt count in a `ChartTooltip`. From 448px each column also
 * prints its whole-euro figure, faded while the tooltip covers it.
 *
 * Every other period is compared on the slip instead (`SlipComparison`).
 */
export function MonthlySpendingSection({ months }: { months: MonthlyColumns }) {
	const { columns, ticks, note } = months;

	return (
		<ListSection title="Monthly spending" className="@container">
			{/* Room above the columns for the printed figure, and left for the scale. */}
			<div className="relative mt-8 ml-12 h-44">
				<ChartScale ticks={ticks} />
				<ol
					aria-label={months.chartLabel}
					className="relative grid h-full auto-cols-fr grid-flow-col"
				>
					{columns.map((column, i) => {
						// A month with receipts never shrinks to nothing: a few euros
						// under a large ceiling still gets a visible stub.
						const height =
							column.heightFraction > 0
								? `max(2px, ${pct(column.heightFraction)})`
								: "0%";
						return (
							<li
								key={column.monthKey}
								// biome-ignore lint/a11y/noNoninteractiveTabindex: focus is how a keyboard (or a tap) gets the figure the hover tooltip shows
								tabIndex={0}
								// Escape dismisses the tooltip without moving on.
								onKeyDown={(event) => {
									if (event.key === "Escape") event.currentTarget.blur();
								}}
								className="focus-ring group relative flex h-full min-w-0 items-end justify-center rounded-field"
							>
								{column.receiptCount > 0 && (
									<span
										aria-hidden="true"
										className="absolute left-1/2 hidden -translate-x-1/2 whitespace-nowrap font-mono text-xs tabular-nums transition-opacity group-hover:opacity-0 group-focus:opacity-0 @md:block"
										style={{ bottom: `calc(${height} + 0.25rem)` }}
									>
										{column.shortValueText}
									</span>
								)}
								<div
									aria-hidden="true"
									className="w-[60%] max-w-12 bg-base-content transition-opacity group-hover:opacity-80 group-focus:opacity-80"
									style={{ height, ...(column.inProgress ? HATCH : {}) }}
								/>
								<ChartTooltip
									index={i}
									count={columns.length}
									markBottom={height}
									title={
										column.inProgress ? `${column.title} to date` : column.title
									}
									value={
										column.receiptCount > 0
											? `${column.valueText} · ${describeCount(column.receiptCount, "receipt")}`
											: "No receipts"
									}
								/>
							</li>
						);
					})}
				</ol>
			</div>
			<div
				aria-hidden="true"
				className="mt-2 ml-12 grid auto-cols-fr grid-flow-col"
			>
				{columns.map((column) => (
					<span
						key={column.monthKey}
						className="flex flex-col items-center text-sm leading-5"
					>
						{column.label}
						{column.inProgress && (
							<span className="whitespace-nowrap text-base-content/80 text-xs leading-4">
								to date
							</span>
						)}
					</span>
				))}
			</div>
			{note && (
				<p className="mt-3 text-pretty text-base-content/80 text-sm">{note}</p>
			)}
		</ListSection>
	);
}

/**
 * The scale and its gridlines. The labels sit left of the plot (`right-full`),
 * so they can't drift from the gridlines however tall the row below runs.
 */
function ChartScale({ ticks }: { ticks: ComparisonTick[] }) {
	return ticks.map((tick) => (
		<div key={tick.label} aria-hidden="true">
			<span
				className="absolute right-full mr-2 translate-y-1/2 whitespace-nowrap font-mono text-base-content/80 text-xs tabular-nums"
				style={{ bottom: pct(tick.fraction) }}
			>
				{tick.label}
			</span>
			<div
				className={`absolute inset-x-0 border-t ${
					tick.fraction === 0 ? "border-hairline" : "border-hairline-soft"
				}`}
				style={{ bottom: pct(tick.fraction) }}
			/>
		</div>
	));
}
