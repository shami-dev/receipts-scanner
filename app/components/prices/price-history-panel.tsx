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
/** A fixed width, so the figures beside it keep theirs — narrower where a card is. */
const SPARKLINE_WIDTH = "w-28 shrink-0 self-center sm:w-40 lg:w-28 xl:w-40";

const xPercent = (monthIndex: number, monthCount: number) =>
	((monthIndex + 0.5) / monthCount) * 100;

function svgPoint(point: PriceChartPoint, monthCount: number) {
	return {
		x: xPercent(point.monthIndex, monthCount),
		y: 100 - point.yFraction * 100,
	};
}

/**
 * The headline store's line, on the panel's shared month axis — the same
 * solid/dotted and hollow-offer rules as `/prices`'s chart, without its
 * scale: the figures sit beside it, and the card is a way into `/prices`.
 */
function Sparkline({
	card,
	panel,
}: {
	card: PricePanelCard;
	panel: PricePanel;
}) {
	const { monthCount } = panel;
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
				{card.points.map((point) => (
					<span
						key={point.monthIndex}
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
			<div className="mt-1 flex justify-between text-base-content/70 text-xs leading-4">
				<span>{panel.firstMonthLabel}</span>
				<span>{panel.lastMonthLabel}</span>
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
			<span className="flex items-center gap-1 whitespace-nowrap tabular-nums">
				{Icon && <Icon className="h-4 w-4 shrink-0" />}
				{card.summary}
			</span>
			<span className="block truncate">{card.storeText}</span>
		</p>
	);
}

function PriceCard({
	card,
	panel,
	desktopOnly,
}: {
	card: PricePanelCard;
	panel: PricePanel;
	/** Past `STACKED_CAP`: hidden until the cards sit in rows. */
	desktopOnly: boolean;
}) {
	return (
		<li className={`${desktopOnly ? "hidden lg:flex" : "flex"} ${CARD}`}>
			<div className="min-w-0 flex-1">
				<h3 className="truncate font-medium text-sm">{card.title}</h3>
				<p className="mt-1 flex items-baseline gap-1">
					<span className="font-mono font-semibold text-xl tabular-nums">
						{card.priceText}
					</span>
					<span className="whitespace-nowrap text-base-content/70 text-xs">
						{card.unitLabel}
					</span>
				</p>
				<Summary card={card} />
				<p className="sr-only">{card.sentence}</p>
			</div>
			<Sparkline card={card} panel={panel} />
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
		<PanelCard title="Price history" className="lg:col-span-2">
			<ul aria-busy="true" aria-label="Loading price history" className={GRID}>
				{[0, 1, 2].map((i) => (
					<li key={i} className={`flex ${CARD}`}>
						<div className="flex-1 space-y-2">
							<div className="skeleton h-3 w-16" />
							<div className="skeleton h-6 w-20" />
							<div className="skeleton h-3 w-24" />
						</div>
						<div className={`skeleton h-14 ${SPARKLINE_WIDTH}`} />
					</li>
				))}
			</ul>
		</PanelCard>
	);
}

/**
 * "Price history" on the dashboard: the highest-spend products with a price
 * history, compact, with "View all prices" to `/prices`. Not drawn at all when no
 * product qualifies.
 */
export function PriceHistoryPanel({ panel }: { panel: PricePanel }) {
	return (
		<PanelCard title="Price history" meta={SEE_ALL} className="lg:col-span-2">
			<ul className={GRID}>
				{panel.cards.map((card, index) => (
					<PriceCard
						key={`${card.productId}:${card.unitLabel}`}
						card={card}
						panel={panel}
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
