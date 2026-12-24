import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	useState,
} from "react";
import type {
	PriceCard,
	PriceChartPoint,
	StoreMarker,
} from "~/lib/price-history-cards";

/**
 * One product's monthly prices: a line per store over the card's own month
 * axis (`priceMonths`), drawn the way the `/prices` mockup has it.
 *
 * - The headline store (the one the card's figure is about) is the one
 *   coloured line, with circles. Other stores are grey, with squares and
 *   diamonds, so identity never rests on colour alone.
 * - A hollow marker is a month bought only on offer. It is never joined to
 *   the line, so an offer can't pass for the regular price.
 * - The headline line runs solid between neighbouring months and dotted
 *   across months with no regular price. Other stores are always dotted.
 * - A store whose packs vary in weight gets a marker per pack and no line at
 *   all: with no weight to divide by, a line would draw pack sizes as a trend.
 * - From `sm` each line is labelled at the right edge; on a phone the
 *   legend below the chart carries the names instead.
 *
 * Positions are percentages of the plot, so the chart needs no measuring and
 * renders the same on the server. The lines are an SVG stretched over the
 * plot (`preserveAspectRatio="none"` + `non-scaling-stroke` keeps them 2px);
 * the markers are HTML, so they stay round at any width.
 *
 * The plot is a slider over the months with data: hover, or focus and use
 * the arrow keys, for the month's tooltip. `aria-valuetext` reads it out,
 * and a screen-reader table carries every figure besides.
 */

const xPercent = (monthIndex: number, monthCount: number) =>
	((monthIndex + 0.5) / monthCount) * 100;

const HEADLINE_INK = "bg-primary";
/** 3:1 against both themes' ground — the WCAG floor for a mark. */
const SECONDARY_INK = "bg-base-content/55";

function markerShape(marker: StoreMarker): string {
	if (marker === "circle") return "rounded-full";
	if (marker === "diamond") return "rotate-45 scale-90";
	return "rounded-[1px]";
}

/** A store's marker, filled — or hollow for a month bought only on offer. */
export function Marker({
	marker,
	headline,
	hollow = false,
	onInk = false,
	className = "",
}: {
	marker: StoreMarker;
	headline: boolean;
	hollow?: boolean;
	/** Inside the inverted-ink tooltip, where the grey would vanish into its ground. */
	onInk?: boolean;
	className?: string;
}) {
	const ink = headline ? "border-primary" : "border-base-content/55";
	const secondary = onInk ? "bg-base-100/70" : SECONDARY_INK;
	const fill = hollow
		? `border-2 bg-base-100 ${ink}`
		: headline
			? HEADLINE_INK
			: secondary;
	return (
		<span
			aria-hidden="true"
			className={`block size-2 shrink-0 ${markerShape(marker)} ${fill} ${className}`}
		/>
	);
}

function svgPoint(point: PriceChartPoint, monthCount: number) {
	return {
		x: xPercent(point.monthIndex, monthCount),
		y: 100 - point.yFraction * 100,
	};
}

/** The nearest month that has a tooltip — the crosshair snaps to data, never to an empty month. */
function nearestTooltip(card: PriceCard, monthIndex: number): number {
	let best = 0;
	for (const [i, tooltip] of card.tooltips.entries()) {
		if (
			Math.abs(tooltip.monthIndex - monthIndex) <
			Math.abs(card.tooltips[best].monthIndex - monthIndex)
		) {
			best = i;
		}
	}
	return best;
}

export function PriceHistoryChart({ card }: { card: PriceCard }) {
	const { months } = card;
	const monthCount = months.length;
	/** Index into `card.tooltips`, or `null` with no tooltip open. */
	const [active, setActive] = useState<number | null>(null);
	const tooltip = active === null ? null : card.tooltips[active];
	const lastTooltip = card.tooltips.length - 1;

	const tooltipText = (index: number) => {
		const t = card.tooltips[index];
		return [
			t.title,
			...t.rows.map((row) =>
				[
					t.rows.length > 1 ? row.storeName : null,
					row.valueText,
					...row.details,
				]
					.filter(Boolean)
					.join(", "),
			),
		].join(". ");
	};

	/** On hover and on a tap — a still tap on a touchscreen fires no `pointermove`. */
	function handlePointer(event: PointerEvent<HTMLDivElement>) {
		const box = event.currentTarget.getBoundingClientRect();
		const fraction = (event.clientX - box.left) / box.width;
		const monthIndex = Math.min(
			monthCount - 1,
			Math.max(0, Math.floor(fraction * monthCount)),
		);
		setActive(nearestTooltip(card, monthIndex));
	}

	function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		const current = active ?? lastTooltip;
		const next = {
			ArrowLeft: current - 1,
			ArrowDown: current - 1,
			ArrowRight: current + 1,
			ArrowUp: current + 1,
			Home: 0,
			End: lastTooltip,
		}[event.key];
		if (next === undefined) return;
		event.preventDefault();
		setActive(Math.max(0, Math.min(lastTooltip, next)));
	}

	const tooltipX = tooltip ? xPercent(tooltip.monthIndex, monthCount) : 0;

	return (
		<div className="ml-14 sm:mr-24">
			<div className="relative h-36">
				{card.ticks.map((tick) => (
					<div key={tick.label} aria-hidden="true">
						<span
							className="absolute right-full mr-2 translate-y-1/2 whitespace-nowrap font-mono text-base-content/70 text-xs tabular-nums"
							style={{ bottom: `${tick.fraction * 100}%` }}
						>
							{tick.label}
						</span>
						<div
							className={`absolute inset-x-0 border-t ${
								tick.fraction === 0 ? "border-hairline" : "border-hairline-soft"
							}`}
							style={{ bottom: `${tick.fraction * 100}%` }}
						/>
					</div>
				))}

				{tooltip && (
					<div
						aria-hidden="true"
						className="absolute inset-y-0 w-px -translate-x-1/2 bg-base-content/40"
						style={{ left: `${tooltipX}%` }}
					/>
				)}

				<svg
					aria-hidden="true"
					className="absolute inset-0 h-full w-full overflow-visible"
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
				>
					{card.series.map((series) =>
						series.segments.map((segment) => {
							const from = svgPoint(segment.from, monthCount);
							const to = svgPoint(segment.to, monthCount);
							return (
								<line
									key={`${series.storeName}:${segment.from.monthIndex}`}
									x1={from.x}
									y1={from.y}
									x2={to.x}
									y2={to.y}
									vectorEffect="non-scaling-stroke"
									strokeLinecap="round"
									strokeWidth={series.headline ? 2 : 1.5}
									strokeDasharray={segment.dotted ? "2 4" : undefined}
									className={
										series.headline
											? "stroke-primary"
											: "stroke-base-content/55"
									}
								/>
							);
						}),
					)}
				</svg>

				{/* Secondary stores first, so the headline's markers sit on top. */}
				{[...card.series].reverse().map((series) =>
					series.points.map((point, index) => (
						<span
							// Two packs can share a month, and a price.
							key={`${series.storeName}:${index}`}
							className="absolute -translate-x-1/2 translate-y-1/2"
							style={{
								left: `${xPercent(point.monthIndex, monthCount)}%`,
								bottom: `${point.yFraction * 100}%`,
							}}
						>
							<Marker
								marker={series.marker}
								headline={series.headline}
								hollow={point.offerOnly}
								// A surface ring, so a marker stays legible where it crosses a line.
								className="ring-2 ring-base-100"
							/>
						</span>
					)),
				)}

				{card.series.map((series) => (
					<span
						key={series.storeName}
						aria-hidden="true"
						className="absolute left-full ml-3 hidden max-w-21 translate-y-1/2 truncate text-base-content/70 text-xs leading-4 sm:block"
						style={{ bottom: `${series.labelFraction * 100}%` }}
					>
						{series.storeName}
					</span>
				))}

				{tooltip && (
					<div
						aria-hidden="true"
						// Beside its month from `sm`. A phone's plot has no room there, so
						// it sits above, sliding from the plot's left edge to its right as
						// the month does — never past either, and never over the markers.
						// Beside its month it stops at the plot's margins (`mr-24` and
						// `ml-14`, less its own 0.75rem offset) and a long name wraps.
						className={`wrap-anywhere pointer-events-none absolute z-10 w-max rounded-field bg-base-content px-3 py-2 text-base-100 max-sm:bottom-full max-sm:left-(--month-x) max-sm:mb-2 max-sm:max-w-full max-sm:-translate-x-(--month-x) sm:top-0 ${
							tooltipX < 55
								? "sm:left-[calc(var(--month-x)+0.75rem)] sm:max-w-[calc(100%-var(--month-x)+5.25rem)]"
								: "sm:right-[calc(100%-var(--month-x)+0.75rem)] sm:max-w-[calc(var(--month-x)+2.75rem)]"
						}`}
						style={{ "--month-x": `${tooltipX}%` } as CSSProperties}
					>
						<span className="block text-base-100/80 text-xs">
							{tooltip.title}
						</span>
						{tooltip.rows.map((row) => (
							<div key={row.storeName} className="mt-1 first-of-type:mt-0">
								{/* Wraps, so a long name takes the next line and not the price's room. */}
								<span className="flex flex-wrap items-center gap-x-2 font-medium font-mono text-sm tabular-nums">
									<span className="flex items-center gap-2">
										{tooltip.rows.length > 1 && (
											<Marker
												marker={row.marker}
												headline={row.headline}
												onInk
											/>
										)}
										<span>{row.valueText}</span>
									</span>
									{tooltip.rows.length > 1 && (
										<span className="font-sans font-normal text-base-100/80 text-xs">
											{row.storeName}
										</span>
									)}
								</span>
								{row.details.map((detail) => (
									<span key={detail} className="block text-base-100/80 text-xs">
										{detail}
									</span>
								))}
							</div>
						))}
					</div>
				)}

				<div
					role="slider"
					tabIndex={0}
					aria-label={`${card.fullName}, price by month`}
					aria-valuemin={0}
					aria-valuemax={lastTooltip}
					aria-valuenow={active ?? lastTooltip}
					aria-valuetext={tooltipText(active ?? lastTooltip)}
					className="focus-ring absolute inset-0 z-20 rounded-field"
					onPointerDown={handlePointer}
					onPointerMove={handlePointer}
					// Lifting a finger counts as leaving; the tapped month stays open
					// until the focus moves on. A scroll that began here cancels instead.
					onPointerLeave={(event) => {
						if (event.pointerType !== "touch") setActive(null);
					}}
					onPointerCancel={() => setActive(null)}
					// A tap focuses the slider after `pointerdown` has picked its month;
					// only a keyboard focus, with nothing picked, starts at the latest.
					onFocus={() => setActive((current) => current ?? lastTooltip)}
					onBlur={() => setActive(null)}
					onKeyDown={handleKeyDown}
				/>
			</div>

			<div aria-hidden="true" className="relative mt-2 h-4">
				{months.map(
					(month, index) =>
						month.showLabel && (
							<span
								key={month.key}
								// On a long axis the last month is at the plot's very edge, and
								// "Sept 26" centred there would cross a phone card's border.
								className="absolute left-[min(var(--month-x),calc(100%-0.5rem))] -translate-x-1/2 whitespace-nowrap text-base-content/70 text-xs leading-4"
								style={
									{
										"--month-x": `${xPercent(index, monthCount)}%`,
									} as CSSProperties
								}
							>
								{month.label}
							</span>
						),
				)}
			</div>
		</div>
	);
}
