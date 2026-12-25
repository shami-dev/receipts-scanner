import { Link } from "react-router";
import { PanelCard } from "~/components/dashboard/panel-card";
import { PriceHistoryCard } from "~/components/prices/price-history-card";
import { PriceRowPanel } from "~/components/prices/price-row-panel";
import { StoreComparisonPanel } from "~/components/prices/store-comparison-panel";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { userContext } from "~/lib/context";
import { describeCount } from "~/lib/format";
import { withLoaderCache } from "~/lib/loader-cache";
import {
	buildPriceHistory,
	rankPriceHistoryBySpend,
} from "~/lib/price-history";
import { buildPricesPage } from "~/lib/price-history-cards";
import { getPriceHistoryPurchasesForUser } from "~/lib/receipts.server";
import { buildStoreComparisons } from "~/lib/store-comparison";

import type { Route } from "./+types/prices";

export async function loader({ context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const { purchases, omittedForNoPrintedAmount } =
		await getPriceHistoryPurchasesForUser(user.id);
	const omitted = [...omittedForNoPrintedAmount.values()].reduce(
		(sum, count) => sum + count,
		0,
	);
	return {
		...buildPricesPage(
			rankPriceHistoryBySpend(buildPriceHistory(purchases)),
			omitted,
		),
		compare: buildStoreComparisons(purchases, new Date()),
	};
}

/**
 * Going back to the list shows the copy loaded moments ago rather than asking
 * the server again; see `withLoaderCache`.
 */
export async function clientLoader({
	request,
	serverLoader,
}: Route.ClientLoaderArgs) {
	return withLoaderCache(request, serverLoader);
}
// Also on hydration, so the page the visit started on is cached too.
// `serverLoader()` returns the server-rendered data there without a request.
clientLoader.hydrate = true as const;

export function meta() {
	return [{ title: "Prices · Receipts Scanner" }];
}

/**
 * "Prices": first which store is cheapest for the kinds of product bought in
 * two or more ("Compare stores"), then every product bought in two or more
 * months, in four groups — price changes first, as full cards, then the
 * products with no change to show, as panels of rows that open into the same
 * chart. The last group, "Same price", is often the longest, so it starts
 * closed. Most spent first inside each group.
 */
export default function Prices({ loaderData }: Route.ComponentProps) {
	const {
		compare,
		productCount,
		changed,
		pack,
		noComparison,
		same,
		omittedNote,
	} = loaderData;
	const hasCompare =
		compare.comparisons.length > 0 || compare.missingSizes.length > 0;
	/** "Same price" has the least to say, so it waits closed unless it's all there is. */
	const collapseSame = Boolean(
		hasCompare || changed.length > 0 || pack || noComparison,
	);
	return (
		<>
			{/* Full-bleed rule, like the dashboard's header: the negative margins
			 * undo the layout's inset so the border spans the viewport. */}
			<header className="-mx-3 -mt-4 mb-4 border-hairline border-b px-3 sm:-mx-4 sm:px-4">
				<div className="mx-auto max-w-7xl py-3">
					<div className="flex items-baseline justify-between gap-x-4">
						<h1 className="font-semibold text-xl tracking-tight">Prices</h1>
						{productCount > 0 && (
							<p className="shrink-0 text-base-content/70 text-sm">
								{describeCount(productCount, "product")}
							</p>
						)}
					</div>
					<p className="mt-1 text-pretty text-base-content/70 text-sm">
						Prices per kg, per litre or per item, as the store charged them.
						Loyalty card discounts aren&apos;t included.
					</p>
					{omittedNote && (
						<p className="mt-1 text-pretty text-base-content/70 text-sm">
							{omittedNote}
						</p>
					)}
				</div>
			</header>

			<main className="mx-auto flex max-w-7xl flex-col gap-5">
				{hasCompare && <StoreComparisonPanel group={compare} />}
				{productCount === 0 && !hasCompare ? (
					<PanelCard>
						<div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
							<h2 className="font-medium text-base">Nothing to compare yet</h2>
							<p className="text-pretty text-base-content/70 text-sm">
								A product shows up here once you&apos;ve bought it in two
								different months or in two stores.
							</p>
							<Link to="/upload" className="btn btn-primary btn-sm mt-2">
								Upload receipts
							</Link>
						</div>
					</PanelCard>
				) : (
					<>
						{changed.length > 0 && (
							<section>
								<div className="flex items-baseline justify-between gap-4">
									<h2 className="font-medium text-base">Price changed</h2>
									<p className="shrink-0 text-base-content/70 text-sm">
										{describeCount(changed.length, "product")}
									</p>
								</div>
								<div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
									{changed.map((card) => (
										<PriceHistoryCard
											key={`${card.productId}:${card.unitLabel}`}
											card={card}
										/>
									))}
								</div>
							</section>
						)}
						{(pack || noComparison) && (
							<div
								className={`grid grid-cols-1 items-start gap-5 ${pack && noComparison ? "lg:grid-cols-2" : ""}`}
							>
								{pack && <PriceRowPanel group={pack} />}
								{noComparison && <PriceRowPanel group={noComparison} />}
							</div>
						)}
						{same && <PriceRowPanel group={same} collapsed={collapseSame} />}
					</>
				)}
			</main>
		</>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load your prices"
			description="Your receipts are safe — only this page failed to load. Try again in a moment."
			to="/prices"
			label="Reload prices"
		/>
	);
}
