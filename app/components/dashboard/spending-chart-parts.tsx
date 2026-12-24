import type { CSSProperties } from "react";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	EqualsIcon,
	InfoIcon,
} from "~/components/icons";
import type { ComparisonStrip, ComparisonTick } from "~/lib/period-comparison";

/**
 * The pieces "Monthly spending" draws in both its views — the two-column
 * comparison (`PeriodComparisonChart`) and Last 6 months' column per month
 * (`MonthlyColumnsChart`) — so the scale, the "to date" hatch and the strip
 * under the chart are one design.
 */

/** A -45° hatch over a running period's column, so "to date" doesn't rest on colour alone. */
export const HATCH: CSSProperties = {
	backgroundImage:
		"repeating-linear-gradient(-45deg, transparent 0 3px, color-mix(in oklch, var(--color-base-100) 70%, transparent) 3px 5px)",
};

export const pct = (fraction: number) =>
	`${Math.max(0, Math.min(1, fraction)) * 100}%`;

/**
 * The scale and its gridlines. Render it inside the plot's `relative` box: the
 * labels sit left of it (`right-full`), so they can't drift from the gridlines
 * however tall the label row below runs.
 */
export function ChartScale({ ticks }: { ticks: ComparisonTick[] }) {
	return ticks.map((tick) => (
		<div key={tick.label} aria-hidden="true">
			<span
				className="absolute right-full mr-2 translate-y-1/2 whitespace-nowrap font-mono text-base-content/70 text-xs tabular-nums"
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

/**
 * The strip under the chart: the period's state and the difference, the
 * receipts each side rests on, the comparison's dates and the average. Below
 * `sm` it is down to `compactSentence` — or gone, without one.
 */
export function SpendingStrip({ strip }: { strip: ComparisonStrip }) {
	const Icon = {
		above: ArrowUpIcon,
		below: ArrowDownIcon,
		same: EqualsIcon,
		info: InfoIcon,
	}[strip.kind];
	return (
		<div
			className={`shrink-0 items-start gap-2 rounded-field bg-primary/10 px-3 py-2 text-sm sm:flex ${
				strip.compactSentence ? "flex" : "hidden"
			}`}
		>
			<span className="flex h-5 shrink-0 items-center">
				<Icon aria-hidden className="hidden h-4 w-4 text-primary sm:block" />
				<InfoIcon aria-hidden className="h-4 w-4 text-primary sm:hidden" />
			</span>
			<div>
				<p className="text-pretty sm:hidden">{strip.compactSentence}</p>
				<p className="hidden text-pretty sm:block">{strip.sentence}</p>
				{strip.counts && (
					<p className="hidden text-pretty sm:block">{strip.counts}</p>
				)}
				{strip.detail && (
					<p className="hidden text-pretty text-base-content/70 sm:block">
						{strip.detail}
					</p>
				)}
				{strip.note && (
					<p className="hidden text-pretty text-base-content/70 sm:block">
						{strip.note}
					</p>
				)}
			</div>
		</div>
	);
}
