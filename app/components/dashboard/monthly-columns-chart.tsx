import { ChartTooltip } from "~/components/dashboard/chart-tooltip";
import {
	ChartScale,
	HATCH,
	pct,
	SpendingStrip,
} from "~/components/dashboard/spending-chart-parts";
import { describeCount } from "~/lib/format";
import type { MonthlyColumns } from "~/lib/period-comparison";

/**
 * Last 6 months' "Monthly spending": one column per calendar month, oldest on
 * the left, on the same scale, frame and strip as the two-column comparison
 * (`PeriodComparisonChart`). The month still running is hatched and labelled
 * "to date", so a month that has barely started doesn't read as a drop. A
 * month with no receipts keeps its slot and its label, with no column and no
 * printed figure.
 *
 * Six columns leave about 40px each in a phone's panel — too narrow for an
 * exact figure — so hovering or focusing (tapping, on a phone) a column shows
 * its total and receipt count in a `ChartTooltip`. From a 448px panel each
 * column also prints its whole-euro figure, faded while the tooltip covers it.
 *
 * The body is `h-74` (296px) and `h-79` from `sm`, as the comparison's is, so
 * the panel doesn't resize when the period changes.
 */
export function MonthlyColumnsChart({ months }: { months: MonthlyColumns }) {
	const { columns, ticks, strip } = months;

	return (
		<div className="@container">
			<div className="flex h-74 flex-col gap-3 px-4 py-4 sm:h-79">
				{/* Room above the columns for the printed figure. */}
				<div className="ml-14 flex min-h-0 flex-1 flex-col">
					<div className="relative mt-6 min-h-0 flex-1">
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
												className="absolute left-1/2 hidden -translate-x-1/2 whitespace-nowrap font-mono font-semibold text-base-content text-xs tabular-nums transition-opacity group-hover:opacity-0 group-focus:opacity-0 @md:block"
												style={{ bottom: `calc(${height} + 0.25rem)` }}
											>
												{column.shortValueText}
											</span>
										)}
										<div
											aria-hidden="true"
											className="w-[60%] max-w-12 rounded-t-(--radius-field) bg-primary transition-opacity group-hover:opacity-80 group-focus:opacity-80"
											style={{
												height,
												...(column.inProgress ? HATCH : {}),
											}}
										/>
										<ChartTooltip
											index={i}
											count={columns.length}
											markBottom={height}
											title={
												column.inProgress
													? `${column.title} to date`
													: column.title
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
						className="mt-2 grid auto-cols-fr grid-flow-col"
					>
						{columns.map((column) => (
							<span
								key={column.monthKey}
								className="flex flex-col items-center text-base-content/80 text-sm leading-5"
							>
								{column.label}
								{column.inProgress && (
									<span className="whitespace-nowrap text-base-content/70 text-xs leading-4">
										to date
									</span>
								)}
							</span>
						))}
					</div>
				</div>

				{strip && <SpendingStrip strip={strip} />}
			</div>
		</div>
	);
}
