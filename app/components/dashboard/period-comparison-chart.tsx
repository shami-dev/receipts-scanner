import {
	ChartScale,
	HATCH,
	pct,
	SpendingStrip,
} from "~/components/dashboard/spending-chart-parts";
import { describeCount } from "~/lib/format";
import type { PeriodComparison } from "~/lib/period-comparison";

/**
 * "Monthly spending": the selected period beside its equivalent span as two
 * columns (one, where there is nothing to compare with), a line under the
 * panel's title on how they were matched, and the difference in a strip below.
 * A scale down the left; each column also prints its own exact figure.
 *
 * The comparison column is the quiet one (`primary/70`: 3.4:1 on winter's
 * ground, 4.7:1 on night's — `/60` and under miss 3:1 in winter) and the
 * selected one is solid. While the selected period is still running it carries
 * a -45° hatch, so "to date" doesn't rest on colour alone, and the strip says
 * it is in progress.
 *
 * The body is `h-74` (296px), and `h-79` from `sm`, where the strip also
 * carries the receipt counts — the height By category's columns and the empty
 * panel hold — so a grid row doesn't resize when the period changes. The
 * chart takes whatever the subtitle and the strip leave.
 */

export function PeriodComparisonChart({
	comparison,
}: {
	comparison: PeriodComparison;
}) {
	const { bars, ticks, strip } = comparison;
	const columns = bars.length === 1 ? "grid-cols-1" : "grid-cols-2";

	return (
		<div className="@container">
			<div className="flex h-74 flex-col gap-3 px-4 py-4 sm:h-79">
				{comparison.subtitle && (
					<p className="text-base-content/70 text-sm">{comparison.subtitle}</p>
				)}

				{/* Room above the columns for the printed figure. */}
				<div className="ml-14 flex min-h-0 flex-1 flex-col">
					<div className="relative mt-6 min-h-0 flex-1">
						<ChartScale ticks={ticks} />
						<ol
							aria-label={comparison.chartLabel}
							className={`relative grid h-full ${columns}`}
						>
							{bars.map((bar) => (
								<li
									key={bar.id}
									className="relative flex h-full min-w-0 items-end justify-center"
								>
									<span
										aria-hidden="true"
										className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-mono font-semibold text-base-content text-sm tabular-nums"
										style={{
											bottom: `calc(${pct(bar.heightFraction)} + 0.5rem)`,
										}}
									>
										{bar.valueText}
									</span>
									<div
										aria-hidden="true"
										className={`w-[52%] max-w-32 rounded-t-(--radius-field) ${
											bar.id === "selected" ? "bg-primary" : "bg-primary/70"
										}`}
										style={{
											height: pct(bar.heightFraction),
											...(bar.inProgress ? HATCH : {}),
										}}
									/>
									<span className="sr-only">
										{bar.datesText}: {bar.valueText} across{" "}
										{describeCount(bar.receiptCount, "receipt")}
										{bar.inProgress ? ", still in progress" : ""}
									</span>
								</li>
							))}
						</ol>
					</div>
					<div aria-hidden="true" className={`mt-2 grid ${columns}`}>
						{bars.map((bar) => (
							<span
								key={bar.id}
								className="text-balance text-center text-base-content/80 text-sm leading-5"
							>
								<span className="@md:hidden">{bar.label}</span>
								<span className="hidden @md:inline">{bar.wideLabel}</span>
							</span>
						))}
					</div>
				</div>

				{/* Below `sm` the header carries the difference (`SpendingHeader`), so
				 * the strip is down to the state — or gone, for a finished period. */}
				<SpendingStrip strip={strip} />
			</div>
		</div>
	);
}
