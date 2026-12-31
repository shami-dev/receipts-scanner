import { Suspense, useEffect, useState } from "react";
import { Await, Link } from "react-router";
import { ArrowDownIcon, ArrowUpIcon } from "~/components/icons";
import { ListSection } from "~/components/ui/list-section";
import type { PricePanel, PricePanelRow } from "~/lib/price-history-cards";
import { displayStoreName } from "~/lib/store-name";

/** Rows on a phone; "View all prices" is right above them. */
const NARROW_CAP = 3;

/** Two layouts of one list, by the section's own width rather than the window's. */
const NARROW = "@lg:hidden";
const WIDE = "@max-lg:hidden";

/** Unique down the panel: one product can be sold both by weight and by the item. */
const rowKey = (row: PricePanelRow) => `${row.productId}:${row.unitText}`;

const SPARKLINE_HEIGHT = 28;
/** Room at each edge for the end dot. */
const SPARKLINE_INSET = 4;

/**
 * A row's price by month, on the axis every row shares, so the same month sits
 * at the same x all the way down. A dot marks the latest price. Packs of
 * varying weight are dots with no line: a line would read as a trend.
 * Decorative — the row's sentence says what it shows.
 */
function Sparkline({
	row,
	monthCount,
	width,
}: {
	row: PricePanelRow;
	monthCount: number;
	width: number;
}) {
	const run = width - 2 * SPARKLINE_INSET;
	const rise = SPARKLINE_HEIGHT - 2 * SPARKLINE_INSET;
	const points = row.points.map(({ monthIndex, yFraction }) => ({
		x:
			SPARKLINE_INSET +
			(monthCount === 1 ? 0.5 : monthIndex / (monthCount - 1)) * run,
		y: SPARKLINE_INSET + (1 - yFraction) * rise,
	}));
	return (
		<svg
			aria-hidden="true"
			width={width}
			height={SPARKLINE_HEIGHT}
			className="block shrink-0 text-base-content"
		>
			{row.joined && (
				<polyline
					points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
					fill="none"
					stroke="currentColor"
					strokeWidth={1.5}
					strokeLinejoin="round"
					strokeLinecap="round"
				/>
			)}
			{(row.joined ? points.slice(-1) : points).map(({ x, y }, i) => (
				<circle
					// biome-ignore lint/suspicious/noArrayIndexKey: several packs can share a month and a price, and the points never reorder
					key={i}
					cx={x}
					cy={y}
					r={row.joined ? 3 : 2}
					fill="currentColor"
				/>
			))}
		</svg>
	);
}

/** The arrow and percentage, or a word where there's none to give. */
function Change({ row }: { row: PricePanelRow }) {
	const { change } = row;
	return (
		<>
			<span className="sr-only">{row.sentence}</span>
			<span
				aria-hidden="true"
				className="inline-flex items-center justify-end gap-1 whitespace-nowrap font-mono text-sm tabular-nums"
			>
				{change ? (
					<>
						{change.direction === "up" && <ArrowUpIcon className="h-3 w-3" />}
						{change.direction === "down" && (
							<ArrowDownIcon className="h-3 w-3" />
						)}
						<span className="font-semibold">{change.text}</span>
					</>
				) : (
					<span className="font-sans text-base-content/80 text-xs">
						{{ pack: "Varies", offer: "Offer", price: "–" }[row.kind]}
					</span>
				)}
			</span>
		</>
	);
}

/** "Chicken breast, per kg", then whatever tells it from the other rows. */
function ItemName({ row }: { row: PricePanelRow }) {
	const details = [
		row.printedName,
		row.storeName && displayStoreName(row.storeName),
	].filter(Boolean);
	return (
		<>
			{row.title}
			{row.unitText && `, ${row.unitText}`}
			{details.length > 0 && (
				<span className="block text-base-content/80 text-xs">
					{details.join(", ")}
				</span>
			)}
		</>
	);
}

function NarrowRow({
	row,
	monthCount,
}: {
	row: PricePanelRow;
	monthCount: number;
}) {
	return (
		<li>
			<Link
				to="/prices"
				prefetch="intent"
				className="row-wash flex min-h-14 items-center gap-3 border-hairline border-b py-2 text-sm"
			>
				<span className="wrap-anywhere min-w-0 flex-1">
					<ItemName row={row} />
					<span
						aria-hidden="true"
						className="block font-mono text-base-content/80 text-xs tabular-nums"
					>
						{row.first && `${row.first.priceText} → `}
						{row.latestText}
					</span>
				</span>
				<Sparkline row={row} monthCount={monthCount} width={72} />
				<span className="min-w-12 text-right">
					<Change row={row} />
				</span>
			</Link>
		</li>
	);
}

function WideRow({
	row,
	monthCount,
	nameMonth,
}: {
	row: PricePanelRow;
	monthCount: number;
	/** The rows start in different months, so each says its own. */
	nameMonth: boolean;
}) {
	const price = "text-right font-mono tabular-nums";
	return (
		<tr className="relative isolate h-11">
			<th
				scope="row"
				className="wrap-anywhere border-hairline border-b py-1 pr-4 text-left font-normal"
			>
				<Link to="/prices" prefetch="intent" className="row-link row-wash-link">
					<ItemName row={row} />
				</Link>
			</th>
			<td className="border-hairline border-b">
				<Sparkline row={row} monthCount={monthCount} width={112} />
			</td>
			{row.kind === "pack" ? (
				// A range is as wide as two prices, and has no first and latest.
				<td colSpan={2} className={`border-hairline border-b ${price}`}>
					{row.latestText}
				</td>
			) : (
				<>
					<td className={`border-hairline border-b ${price}`}>
						{row.first ? (
							<>
								{row.first.priceText}
								{nameMonth && (
									<span className="block font-sans text-base-content/80 text-xs">
										{row.first.monthText}
									</span>
								)}
							</>
						) : (
							<span aria-hidden="true" className="text-base-content/80">
								–
							</span>
						)}
					</td>
					<td className={`border-hairline border-b ${price}`}>
						{row.latestText}
					</td>
				</>
			)}
			<td className="border-hairline border-b text-right">
				<Change row={row} />
			</td>
		</tr>
	);
}

const HEAD_CELL = "border-hairline border-b py-2 font-normal";

/**
 * "Prices" on the dashboard: the first few products of `/prices`, the biggest
 * change on top, with "View all prices" to the rest; every row leads there too. A table
 * where there is room for one, and a shorter list on a phone. Not drawn at all
 * when no product qualifies.
 */
export function PriceHistoryPanel({ panel }: { panel: PricePanel }) {
	const { rows, storeName, firstMonthText, monthCount } = panel;
	return (
		<ListSection
			title="Prices"
			note={storeName && `at ${displayStoreName(storeName)}`}
			meta={
				<Link
					to="/prices"
					className="focus-ring inline-flex min-h-11 items-center whitespace-nowrap rounded-field text-primary-ink text-sm hover:underline"
				>
					View all prices
				</Link>
			}
			className="@container"
		>
			<ul className={NARROW}>
				{rows.slice(0, NARROW_CAP).map((row) => (
					<NarrowRow key={rowKey(row)} row={row} monthCount={monthCount} />
				))}
			</ul>
			{/* `relative` holds the rows' stretched links inside the table in a
			 * browser that can't position a `<tr>`. */}
			<div className={`relative ${WIDE}`}>
				<table className="w-full table-fixed border-separate border-spacing-0 text-sm">
					<thead className="text-base-content/80 text-xs">
						<tr>
							<th scope="col" className={`w-[30%] text-left ${HEAD_CELL}`}>
								Item
							</th>
							<th scope="col" className={`w-[22%] text-left ${HEAD_CELL}`}>
								By month
							</th>
							<th scope="col" className={`w-[16%] text-right ${HEAD_CELL}`}>
								{firstMonthText ? `In ${firstMonthText}` : "First"}
							</th>
							<th scope="col" className={`w-[16%] text-right ${HEAD_CELL}`}>
								Latest
							</th>
							<th scope="col" className={`w-[16%] text-right ${HEAD_CELL}`}>
								Change
							</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<WideRow
								key={rowKey(row)}
								row={row}
								monthCount={monthCount}
								nameMonth={firstMonthText === null}
							/>
						))}
					</tbody>
				</table>
			</div>
		</ListSection>
	);
}

/** The section's frame at its usual height, with no "View all prices" yet. */
export function PricePanelSkeleton() {
	const row = "flex items-center gap-3 border-hairline border-b";
	return (
		<ListSection title="Prices" className="@container">
			<div aria-busy="true">
				<span className="sr-only">Loading prices…</span>
				{[0, 1, 2].map((i) => (
					<div key={i} className={`h-14 ${row} ${NARROW}`}>
						<div className="flex flex-1 flex-col gap-2">
							<div className="skeleton h-3 w-24" />
							<div className="skeleton h-3 w-32" />
						</div>
						<div className="skeleton h-4 w-18" />
						<div className="skeleton h-3 w-12" />
					</div>
				))}
				<div className={`h-9 ${row} ${WIDE}`} />
				{[0, 1, 2, 3, 4, 5].map((i) => (
					<div key={i} className={`h-11 ${row} ${WIDE}`}>
						<div className="w-[30%]">
							<div className="skeleton h-3 w-28" />
						</div>
						<div className="skeleton h-4 w-28" />
						<div className="skeleton ml-auto h-3 w-40" />
					</div>
				))}
			</div>
		</ListSection>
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

/** A failed load: no section, and the rest of the dashboard untouched. */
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
