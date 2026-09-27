import type { CSSProperties } from "react";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	EqualsIcon,
	InfoIcon,
} from "~/components/icons";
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
 * The body is `h-74` (296px) — the height By category's columns and the empty
 * panel hold — so a grid row doesn't resize when the period changes. The
 * chart takes whatever the subtitle and the strip leave.
 */

const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(-45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

const pct = (fraction: number) =>
	`${Math.max(0, Math.min(1, fraction)) * 100}%`;

export function PeriodComparisonChart({
	comparison,
}: {
	comparison: PeriodComparison;
}) {
	const { bars, ticks, strip } = comparison;
	const Icon = {
		above: ArrowUpIcon,
		below: ArrowDownIcon,
		same: EqualsIcon,
		info: InfoIcon,
	}[strip.kind];
	const columns = bars.length === 1 ? "grid-cols-1" : "grid-cols-2";

	return (
		<div className="@container">
			<div className="flex h-74 flex-col gap-3 px-4 py-4">
				{comparison.subtitle && (
					<p className="text-base-content/70 text-sm">{comparison.subtitle}</p>
				)}

				{/* Room above the columns for the printed figure. */}
				<div className="ml-14 flex min-h-0 flex-1 flex-col">
					<div className="relative mt-6 min-h-0 flex-1">
						{/* The scale sits left of the plot (`right-full`), so it can't drift
						 * from the gridlines however tall the label row below runs. */}
						{ticks.map((tick) => (
							<div key={tick.label} aria-hidden="true">
								<span
									className="absolute right-full mr-2 translate-y-1/2 whitespace-nowrap font-mono text-base-content/70 text-xs tabular-nums"
									style={{ bottom: pct(tick.fraction) }}
								>
									{tick.label}
								</span>
								<div
									className={`absolute inset-x-0 border-t ${
										tick.fraction === 0
											? "border-hairline"
											: "border-hairline-soft"
									}`}
									style={{ bottom: pct(tick.fraction) }}
								/>
							</div>
						))}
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
				<div
					className={`shrink-0 items-start gap-2 rounded-field bg-primary/10 px-3 py-2 text-sm sm:flex ${
						strip.compactSentence ? "flex" : "hidden"
					}`}
				>
					<span className="flex h-5 shrink-0 items-center">
						<Icon
							aria-hidden
							className="hidden h-4 w-4 text-primary sm:block"
						/>
						<InfoIcon aria-hidden className="h-4 w-4 text-primary sm:hidden" />
					</span>
					<div>
						<p className="sm:hidden">{strip.compactSentence}</p>
						<p className="hidden sm:block">{strip.sentence}</p>
						{strip.detail && (
							<p className="hidden text-base-content/70 sm:block">
								{strip.detail}
							</p>
						)}
						{strip.note && (
							<p className="hidden text-base-content/70 sm:block">
								{strip.note}
							</p>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
