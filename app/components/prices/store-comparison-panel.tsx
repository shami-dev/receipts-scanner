import { useState } from "react";
import { Link } from "react-router";
import { ExpandToggle } from "~/components/dashboard/expand-toggle";
import { PanelCard } from "~/components/dashboard/panel-card";
import { Badge } from "~/components/ui/badge";
import { useIsDemo } from "~/hooks/use-is-demo";
import { describeCount } from "~/lib/format";
import type {
	MissingSize,
	StoreComparison,
	StoreComparisons,
	StorePriceRow,
} from "~/lib/store-comparison";
import { Caret } from "./price-row-panel";

/** Rows shown before "Show all". */
const COMPARISON_CAP = 5;

const SUMMARY =
	"focus-ring-inset flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-wash [&::-webkit-details-marker]:hidden";

/**
 * "Compare stores": where the same kind of product costs least, a row each,
 * opening into every store's price. The products a missing size keeps out wait
 * closed under them, each with a way to add it.
 *
 * `overflow-hidden` keeps the last row's hover inside the panel's round
 * corners, whichever row that is; focus rings are drawn inside the rows.
 */
export function StoreComparisonPanel({
	group: { comparisons, missingSizes, missingSizesText },
}: {
	group: StoreComparisons;
}) {
	const [showAll, setShowAll] = useState(false);
	const shown = showAll ? comparisons : comparisons.slice(0, COMPARISON_CAP);
	return (
		<PanelCard className="overflow-hidden">
			<header className="px-4 py-3">
				<div className="flex items-baseline justify-between gap-4">
					<h2 className="font-medium text-base">Compare stores</h2>
					{comparisons.length > 0 && (
						<p className="shrink-0 text-base-content/70 text-sm">
							{describeCount(comparisons.length, "product")}
						</p>
					)}
				</div>
				<p className="text-pretty text-base-content/70 text-sm">
					The latest regular price in each store for the same kind of product.
					Quality can differ.
				</p>
			</header>
			{shown.length > 0 && (
				<ul>
					{shown.map((comparison) => (
						<ComparisonRow key={comparison.key} comparison={comparison} />
					))}
				</ul>
			)}
			{comparisons.length > COMPARISON_CAP && (
				<ExpandToggle
					expanded={showAll}
					onToggle={() => setShowAll((v) => !v)}
					collapsedLabel={`Show all ${comparisons.length} products`}
				/>
			)}
			{missingSizesText && (
				<MissingSizes text={missingSizesText} products={missingSizes} />
			)}
		</PanelCard>
	);
}

/**
 * One product. A native `<details>`, for the reasons `PriceRow` gives. The
 * sentence is one part per line on a phone and runs on from `lg`, where the
 * punctuation between its parts shows.
 */
function ComparisonRow({ comparison }: { comparison: StoreComparison }) {
	const { title, headline, lead, notes, priceText, unitLabel } = comparison;
	return (
		<li className="border-hairline border-t">
			<details className="group/details">
				<summary className={SUMMARY}>
					<span className="min-w-0 flex-1 lg:flex lg:gap-3">
						<span className="wrap-anywhere block font-medium text-sm leading-5 lg:w-64 lg:shrink-0">
							{title}
						</span>
						<span className="wrap-anywhere block text-base-content/70 text-xs lg:min-w-0 lg:flex-1 lg:text-sm lg:leading-5">
							<span className="block lg:inline">{headline}</span>
							{lead && (
								<>
									<span className="hidden lg:inline">, </span>
									<span className="block lg:inline">{lead}</span>
								</>
							)}
							{notes.map((note) => (
								<span key={note} className="block lg:inline">
									<span className="hidden lg:inline"> · </span>
									{note}
								</span>
							))}
						</span>
					</span>
					<span className="shrink-0 text-right lg:flex lg:items-baseline lg:gap-2">
						<span className="block font-medium font-mono text-sm tabular-nums leading-5">
							{priceText}
						</span>
						<span className="block text-base-content/70 text-xs">
							{unitLabel}
						</span>
					</span>
					<span className="flex h-5 shrink-0 items-center">
						<Caret className="group-open/details:rotate-180" />
					</span>
				</summary>
				<div className="px-4 pb-3">
					<ul>
						{comparison.stores.map((store) => (
							<StoreRow
								key={store.storeName}
								store={store}
								unitLabel={unitLabel}
							/>
						))}
					</ul>
					{comparison.leftOut.map((note) => (
						<p
							key={note}
							className="text-pretty border-hairline-soft border-t py-2 text-base-content/70 text-xs"
						>
							{note}
						</p>
					))}
				</div>
			</details>
		</li>
	);
}

/**
 * One store's price: three lines on a phone, columns from `lg`. The wrappers
 * a phone needs are `lg:contents`, so there their children are the columns;
 * `order` then moves the price from beside the name to the end.
 */
function StoreRow({
	store,
	unitLabel,
}: {
	store: StorePriceRow;
	unitLabel: string;
}) {
	const dot = <span className="lg:hidden"> · </span>;
	return (
		<li className="border-hairline-soft border-t py-2 text-base-content/70 text-xs lg:grid lg:grid-cols-[10rem_minmax(0,1fr)_7rem_13rem_6rem_9rem] lg:items-baseline lg:gap-x-4">
			<div className="flex items-baseline justify-between gap-3 lg:contents">
				<span className="wrap-anywhere flex min-w-0 flex-wrap items-center gap-x-2 font-medium text-base-content text-sm leading-5">
					{store.storeName}
					{store.offer && <Badge tone="neutral">Offer</Badge>}
				</span>
				<span className="shrink-0 whitespace-nowrap text-right lg:order-last">
					<span
						className={`font-mono text-base-content text-sm tabular-nums leading-5 ${store.leads ? "font-medium" : ""}`}
					>
						{store.priceText}
					</span>{" "}
					{unitLabel}
				</span>
			</div>
			<span className="wrap-anywhere block">{store.printedName}</span>
			<div className="lg:contents">
				<span className="whitespace-nowrap lg:whitespace-normal">
					{store.sizeText}
				</span>
				{dot}
				<span>
					<span className="whitespace-nowrap">{store.paidText}</span>
					{store.cardPaidText && (
						<>
							{dot}
							<span className="hidden lg:inline">, </span>
							<span className="whitespace-nowrap">
								{store.cardPaidText} with your card
							</span>
						</>
					)}
				</span>
				{dot}
				<span className="whitespace-nowrap">{store.dateText}</span>
			</div>
		</li>
	);
}

function MissingSizes({
	text,
	products,
}: {
	text: string;
	products: MissingSize[];
}) {
	// The demo can't save an edit.
	const canEdit = !useIsDemo();
	return (
		<details className="group/missing border-hairline border-t">
			<summary className={SUMMARY}>
				<span className="min-w-0 flex-1 text-pretty text-base-content/70 text-sm leading-5">
					{text}
				</span>
				<span className="flex h-5 shrink-0 items-center">
					<Caret className="group-open/missing:rotate-180" />
				</span>
			</summary>
			<ul>
				{products.map((product) => (
					<li
						key={product.key}
						className={`flex items-baseline justify-between gap-4 border-hairline-soft border-t px-4 py-3 last:rounded-b-box ${canEdit ? "row-link-host" : ""}`}
					>
						<span className="min-w-0">
							<span className="wrap-anywhere block font-medium text-sm leading-5">
								{product.title}
							</span>
							<span className="block text-pretty text-base-content/70 text-xs">
								{product.note}
							</span>
						</span>
						{canEdit && (
							<Link
								to={`/receipts/${encodeURIComponent(product.receiptId)}?edit=1`}
								className="row-link text-link shrink-0 text-sm"
							>
								Add size<span className="sr-only"> for {product.title}</span>
							</Link>
						)}
					</li>
				))}
			</ul>
		</details>
	);
}
