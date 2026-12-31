import { useId } from "react";
import { describeCount } from "~/lib/format";
import type { ComparisonBar, PeriodComparison } from "~/lib/period-comparison";

/** Past this a label beside its bar leaves too little of a phone's slip to draw the bar in. */
const LABEL_BESIDE_MAX = 12;

/**
 * The period against its equivalent span: the difference in words, then a bar
 * for each, on the longer one's scale.
 *
 * How many receipts each side rests on, and both sides' exact dates, show in a
 * box on hover, focus or a tap — a gap that comes from few saved receipts
 * shouldn't read as a drop in spending. A screen reader gets both without it.
 */
export function SlipComparison({
	comparison,
}: {
	comparison: PeriodComparison;
}) {
	const { bars, sentence, counts, detail, note } = comparison;
	const sentenceId = useId();
	const detailsId = useId();
	const stacked = bars.some((bar) => bar.label.length > LABEL_BESIDE_MAX);

	return (
		<>
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls */}
			<div
				role="group"
				aria-labelledby={sentenceId}
				aria-describedby={detailsId}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: focus is how a keyboard (or a tap) gets the details hover shows
				tabIndex={0}
				// Escape dismisses the details without moving on.
				onKeyDown={(event) => {
					if (event.key === "Escape") event.currentTarget.blur();
				}}
				// Above the category rows, which come later and are positioned too.
				className="row-wash group z-10"
			>
				<p id={sentenceId} className="text-balance text-center font-semibold">
					{sentence}
				</p>
				<ul
					className={`mt-3 grid items-center gap-x-3 gap-y-1 text-xs ${
						stacked
							? "grid-cols-[minmax(0,1fr)_max-content]"
							: "grid-cols-[max-content_minmax(0,1fr)_max-content]"
					}`}
				>
					{bars.map((bar) => (
						<BarRow key={bar.id} bar={bar} stacked={stacked} />
					))}
				</ul>
				<div
					id={detailsId}
					role="tooltip"
					className="pointer-events-none absolute inset-x-0 top-full z-10 mt-2 rounded-field bg-slip-ink px-3 py-2 font-sans text-slip-paper text-xs opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100"
				>
					<p>{counts}</p>
					<p>{detail}</p>
				</div>
			</div>
			{note && (
				<p className="mt-3 text-balance text-center text-slip-muted text-xs">
					{note}
				</p>
			)}
		</>
	);
}

function BarRow({ bar, stacked }: { bar: ComparisonBar; stacked: boolean }) {
	const past = bar.id === "comparison";
	return (
		<li
			className={`col-span-full grid grid-cols-subgrid items-center ${past ? "text-slip-muted" : ""} ${stacked && !past ? "mt-2" : ""}`}
		>
			<span className="sr-only">
				{bar.datesText}: {bar.valueText},{" "}
				{describeCount(bar.receiptCount, "receipt")}
			</span>
			<span aria-hidden="true">{bar.label}</span>
			<span
				aria-hidden="true"
				className={`h-2 ${stacked ? "order-last col-span-full" : ""}`}
			>
				<span
					className={`block h-2 ${past ? "bg-slip-past" : "bg-slip-ink"}`}
					style={{ width: `max(2px, ${bar.widthFraction * 100}%)` }}
				/>
			</span>
			<span aria-hidden="true" className="text-right">
				{bar.valueText}
			</span>
		</li>
	);
}
