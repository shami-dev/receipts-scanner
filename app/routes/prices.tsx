import { Link } from "react-router";
import { PanelCard } from "~/components/dashboard/panel-card";
import { PriceHistoryCard } from "~/components/prices/price-history-card";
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

import type { Route } from "./+types/prices";

export async function loader({ context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const { purchases, omittedForNoPrintedWeight } =
		await getPriceHistoryPurchasesForUser(user.id);
	const omitted = [...omittedForNoPrintedWeight.values()].reduce(
		(sum, count) => sum + count,
		0,
	);
	return buildPricesPage(
		rankPriceHistoryBySpend(buildPriceHistory(purchases)),
		omitted,
	);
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
	return [{ title: "Price history · Receipts Scanner" }];
}

/**
 * "Price history": a card per product bought in two or more months, most
 * spent first — its latest in-store price, the change at its main store, and
 * a line per store by month. Built from the `/prices` Figma mockups.
 */
export default function Prices({ loaderData }: Route.ComponentProps) {
	const { months, cards, omittedNote } = loaderData;
	return (
		<>
			{/* Full-bleed rule, like the dashboard's header: the negative margins
			 * undo the layout's inset so the border spans the viewport. */}
			<header className="-mx-3 -mt-4 mb-4 border-hairline border-b px-3 sm:-mx-4 sm:px-4">
				<div className="mx-auto max-w-7xl py-3">
					<div className="flex items-baseline justify-between gap-x-4">
						<h1 className="font-semibold text-xl tracking-tight">
							Price history
						</h1>
						{cards.length > 0 && (
							<p className="shrink-0 text-base-content/70 text-sm">
								{describeCount(cards.length, "product")}
							</p>
						)}
					</div>
					<p className="mt-1 text-pretty text-base-content/70 text-sm">
						Prices per kg or per item, as charged in the shop. Loyalty card
						discounts are not included.
					</p>
					{omittedNote && (
						<p className="mt-1 text-pretty text-base-content/70 text-sm">
							{omittedNote}
						</p>
					)}
				</div>
			</header>

			<main className="mx-auto max-w-7xl">
				{cards.length === 0 ? (
					<PanelCard>
						<div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
							<h2 className="font-medium text-base">Nothing to compare yet</h2>
							<p className="text-pretty text-base-content/70 text-sm">
								A product shows up here once you&apos;ve bought it in two
								different months.
							</p>
							<Link to="/upload" className="btn btn-primary btn-sm mt-2">
								Upload receipts
							</Link>
						</div>
					</PanelCard>
				) : (
					<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
						{cards.map((card) => (
							<PriceHistoryCard
								key={`${card.productId}:${card.unitLabel}`}
								card={card}
								months={months}
							/>
						))}
					</div>
				)}
			</main>
		</>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load your price history"
			description="Your receipts are safe — only this page failed to load. Try again in a moment."
			to="/prices"
			label="Reload"
		/>
	);
}
