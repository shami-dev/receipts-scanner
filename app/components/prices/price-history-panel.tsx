import { Suspense, useEffect, useState } from "react";
import { Await, Link } from "react-router";
import { PanelCard } from "~/components/dashboard/panel-card";
import { ArrowDownIcon, ArrowUpIcon, EqualsIcon } from "~/components/icons";
import type {
	PriceChartPoint,
	PricePanel,
	PricePanelCard,
} from "~/lib/price-history-cards";
import { Marker } from "./price-history-chart";

/** One row: three cards from `lg`, stacked below it. */
const GRID = "grid grid-cols-1 gap-3 p-4 lg:grid-cols-3";
/** Without its `display` — see `STACKED_CAP`. */
const CARD = "gap-4 rounded-box border border-hairline p-4";
/**
 * Cards shown while they stack, below `lg`: six in one column is a long
 * block to scroll past, and "View all prices" is right above them. From `lg` the
 * sixth card completes a second row of three.
 */
const STACKED_CAP = 3;
/** A fixed width, so the figures beside it keep theirs. */
const SPARKLINE_WIDTH = "w-32 shrink-0 self-center";

/**
 * End to end, so the first and last points sit over the labels at the
 * sparkline's two ends; a single month sits mid-line.
 */
const xPercent = (monthIndex: number, monthCount: number) =>
	monthCount === 1 ? 50 : (monthIndex / (monthCount - 1)) * 100;

/** Says which products are here and what their lines are, before a card does. */
const DESCRIPTION = "Price changes first, at your main store, by month";

function svgPoint(point: PriceChartPoint, monthCount: number) {
	return {
		x: xPercent(point.monthIndex, monthCount),
		y: 100 - point.yFraction * 100,
	};
}

/**
 * The headline store's line, from its first month to its last — the same
 * solid/dotted and hollow-offer rules as `/prices`'s chart, without its
 * scale. Each end is labelled with its month and the price plotted there, so
 * the line reads as "from this to this" without a y-axis. Packs of varying
 * weight are dots with no line, and only months under them.
 */
function Sparkline({ card }: { card: PricePanelCard }) {
	const { monthCount } = card;
	return (
		<div aria-hidden="true" className={SPARKLINE_WIDTH}>
			<div className="relative h-10 border-hairline border-b">
				<svg
					aria-hidden="true"
					className="absolute inset-0 h-full w-full overflow-visible"
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
				>
					{card.segments.map((segment) => {
						const from = svgPoint(segment.from, monthCount);
						const to = svgPoint(segment.to, monthCount);
						return (
							<line
								key={segment.from.monthIndex}
								x1={from.x}
								y1={from.y}
								x2={to.x}
								y2={to.y}
								vectorEffect="non-scaling-stroke"
								strokeLinecap="round"
								strokeWidth={2}
								strokeDasharray={segment.dotted ? "2 4" : undefined}
								className="stroke-primary"
							/>
						);
					})}
				</svg>
				{card.points.map((point, index) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: several packs can share a month and a price, and the points never reorder
						key={index}
						className="absolute -translate-x-1/2 translate-y-1/2"
						style={{
							left: `${xPercent(point.monthIndex, monthCount)}%`,
							bottom: `${point.yFraction * 100}%`,
						}}
					>
						<Marker
							marker="circle"
							headline
							hollow={point.offerOnly}
							className="ring-2 ring-base-100"
						/>
					</span>
				))}
			</div>
			<div
				className={`mt-1 flex text-xs leading-4 ${
					card.ends.length > 1 ? "justify-between" : "justify-center"
				}`}
			>
				{card.ends.map((end) => (
					<span
						key={end.monthLabel}
						className={card.ends.length > 1 ? "last:text-right" : "text-center"}
					>
						{end.priceText && (
							<span className="block font-mono tabular-nums">
								{end.priceText}
							</span>
						)}
						<span className="block text-base-content/70">{end.monthLabel}</span>
					</span>
				))}
			</div>
		</div>
	);
}

function Summary({ card }: { card: PricePanelCard }) {
	const Icon =
		card.change &&
		{ up: ArrowUpIcon, down: ArrowDownIcon, same: EqualsIcon }[
			card.change.direction
		];
	return (
		<p aria-hidden="true" className="mt-1 text-base-content/70 text-sm">
			{/* Wraps rather than running under the sparkline: "since September
			 * 2025" is wider than a phone's figure column. The icon stays level
			 * with the first line. */}
			<span className="flex items-start gap-1 tabular-nums">
				{Icon && (
					<span className="flex h-5 shrink-0 items-center">
						<Icon className="h-4 w-4" />
					</span>
				)}
				<span className="text-pretty">{card.summary}</span>
			</span>
			<span className="wrap-anywhere block">{card.storeText}</span>
		</p>
	);
}

function PriceCard({
	card,
	desktopOnly,
}: {
	card: PricePanelCard;
	/** Past `STACKED_CAP`: hidden until the cards sit in rows. */
	desktopOnly: boolean;
}) {
	return (
		<li className={`${desktopOnly ? "hidden lg:flex" : "flex"} ${CARD}`}>
			<div className="min-w-0 flex-1">
				<h3 className="wrap-anywhere font-medium text-sm">{card.title}</h3>
				{card.printedName && (
					<p className="wrap-anywhere text-base-content/70 text-xs">
						{card.printedName}
					</p>
				)}
				{/* The unit drops below a price too wide to share the line with it. A
				 * range is a size smaller on the same line height, so prices stay
				 * level across a row. */}
				<p className="mt-1 flex flex-wrap items-baseline gap-x-1">
					<span
						className={`font-mono font-semibold tabular-nums ${
							card.isRange ? "text-lg/[1.9375rem]" : "text-xl"
						}`}
					>
						{card.priceText}
					</span>
					<span className="whitespace-nowrap text-base-content/70 text-xs">
						{card.unitLabel}
					</span>
				</p>
				{card.priceBySizeText && (
					<p className="text-base-content/70 text-xs">{card.priceBySizeText}</p>
				)}
				<Summary card={card} />
				<p className="sr-only">{card.sentence}</p>
			</div>
			<Sparkline card={card} />
		</li>
	);
}

const SEE_ALL = (
	<Link
		to="/prices"
		className="focus-ring link link-hover link-primary text-sm"
	>
		View all prices
	</Link>
);

/** The mockup's loading state: the frame and three card outlines, no "View all prices" yet. */
function PricePanelSkeleton() {
	return (
		<PanelCard
			title="Prices"
			description={DESCRIPTION}
			className="lg:col-span-2"
		>
			<ul aria-busy="true" aria-label="Loading prices" className={GRID}>
				{[0, 1, 2].map((i) => (
					<li key={i} className={`flex ${CARD}`}>
						{/* A loaded card's height with every line on it, each one line long. */}
						<div className="flex h-35 min-w-0 flex-1 flex-col justify-between">
							<div className="skeleton h-3 w-16" />
							<div className="skeleton h-3 w-24" />
							<div className="skeleton h-6 w-20" />
							<div className="skeleton h-3 w-16" />
							<div className="skeleton h-3 w-24" />
							<div className="skeleton h-3 w-20" />
						</div>
						<div className={`skeleton h-19 ${SPARKLINE_WIDTH}`} />
					</li>
				))}
			</ul>
		</PanelCard>
	);
}

/**
 * "Prices" on the dashboard: the first few products of `/prices`, compact and
 * in its order, with "View all prices" to the rest. Not drawn at all when no
 * product qualifies.
 */
export function PriceHistoryPanel({ panel }: { panel: PricePanel }) {
	return (
		<PanelCard
			title="Prices"
			description={DESCRIPTION}
			meta={SEE_ALL}
			className="lg:col-span-2"
		>
			<ul className={GRID}>
				{panel.cards.map((card, index) => (
					<PriceCard
						key={`${card.productId}:${card.unitLabel}`}
						card={card}
						desktopOnly={index >= STACKED_CAP}
					/>
				))}
			</ul>
		</PanelCard>
	);
}

/** Reports what a load resolved to, so the next load has something to show meanwhile. */
function Resolved({
	panel,
	onResolved,
}: {
	panel: PricePanel | null;
	onResolved: (panel: PricePanel | null) => void;
}) {
	useEffect(() => onResolved(panel), [panel, onResolved]);
	return panel && <PriceHistoryPanel panel={panel} />;
}

/** A failed load: no panel, and the rest of the dashboard untouched. */
function NoPanel() {
	return null;
}

/**
 * The panel streamed in behind a skeleton: the dashboard loader hands over
 * the query's promise without waiting for it, so the rest of the page paints
 * first. A failed or empty load draws nothing — the panel is extra, never
 * the reason the dashboard breaks.
 *
 * Every loader run (a period switch) brings a new promise. A router
 * navigation is a transition, and a transition holds the old screen while an
 * already-shown Suspense boundary waits — so one boundary would stall the
 * whole period switch on this query. Keyed on the navigation, each load is a
 * new boundary that doesn't hold the page, and its fallback is the last panel
 * shown rather than the skeleton again: the figures don't depend on the
 * period, so they don't flicker on a switch.
 */
export function StreamedPriceHistoryPanel({
	panel,
	loadKey,
}: {
	panel: Promise<PricePanel | null>;
	/** The navigation's `location.key` — new with every loader run. */
	loadKey: string;
}) {
	// `undefined` until a load has resolved.
	const [last, setLast] = useState<PricePanel | null>();
	const fallback =
		last === undefined ? (
			<PricePanelSkeleton />
		) : (
			last && <PriceHistoryPanel panel={last} />
		);
	return (
		<Suspense key={loadKey} fallback={fallback}>
			{/* An element, not `null`: `Await` treats a falsy `errorElement` as
			 * none and rethrows to the route's error boundary — and a query the
			 * server gives up streaming (its stream timeout) rejects here, past
			 * the loader's own `catch`. */}
			<Await resolve={panel} errorElement={<NoPanel />}>
				{(resolved) => <Resolved panel={resolved} onResolved={setLast} />}
			</Await>
		</Suspense>
	);
}
