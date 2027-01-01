import { useMemo } from "react";
import type { ShouldRevalidateFunctionArgs } from "react-router";
import {
	FirstReceiptPoster,
	PageFailed,
} from "~/components/dashboard/dashboard-states";
import { SheetLink } from "~/components/dashboard/sheet-link";
import {
	AllPrices,
	PaperWaiting,
	PriceList,
} from "~/components/prices/all-prices";
import { Changes } from "~/components/prices/changes";
import { FindBox } from "~/components/prices/find-box";
import { FindResults, FoundAnswer } from "~/components/prices/find-results";
import { Market } from "~/components/prices/market";
import { PriceSheets } from "~/components/prices/price-sheets";
import { useFind } from "~/components/prices/use-find";
import { usePriceFinder } from "~/components/prices/use-price-finder";
import { useIsDesk } from "~/hooks/use-is-desk";
import { onlyHashChanges } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { dayOf } from "~/lib/insights/period";
import { withLoaderCache } from "~/lib/loader-cache";
import { compareStores, findChanges } from "~/lib/prices/compare";
import { onlyFindChanges } from "~/lib/prices/find-link";
import { buildPriceBook } from "~/lib/prices/price-book.server";
import { sheetId } from "~/lib/prices/sheets";
import type { PriceBook } from "~/lib/prices/types";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";

import type { Route } from "./+types/prices";

/**
 * What everything cost, and where. The server sends the price book once and the
 * browser does the rest: comparing, every sheet, and the search ("Find a
 * price"), which is mostly used standing in a store.
 */
export async function loader({ context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const receipts = await getInsightReceiptsForUser(user.id);
	return {
		book:
			receipts.length > 0 ? buildPriceBook(receipts, dayOf(new Date())) : null,
	};
}

/**
 * Going back to the page shows the copy loaded moments ago rather than asking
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

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	return (
		!onlyHashChanges(args) &&
		!onlyFindChanges(args) &&
		args.defaultShouldRevalidate
	);
}

export function meta() {
	return [{ title: "Prices · Receipts Scanner" }];
}

const HEADING =
	"flex min-h-11 items-center pl-1 font-semibold text-2xl text-ink tracking-tight";

export default function Prices({ loaderData: { book } }: Route.ComponentProps) {
	return book ? <PricesPage book={book} /> : <FirstPrices />;
}

/** Nothing saved yet: no prices and nothing to find. */
const FirstPrices = () => (
	<main className="files-page -mx-3 -my-4 sm:-mx-4">
		<div className="files">
			<div className="mx-auto max-w-lg">
				<h1 className={HEADING}>Prices</h1>
				<FirstReceiptPoster text="What things cost, and where they cost less, shows up here." />
			</div>
		</div>
	</main>
);

function PricesPage({ book }: { book: PriceBook }) {
	const find = useFind();
	const isDesk = useIsDesk();
	const isBeside = isDesk === true;
	const view = usePriceFinder(book, find, isBeside);
	const hit = view?.kind === "found" ? view.picked : null;
	return (
		<main
			className="files-page -mx-3 -my-4 sm:-mx-4"
			data-finding={find.isOpen || undefined}
		>
			<section className="files" aria-labelledby="prices-title">
				<div className="files-head">
					<h1
						id="prices-title"
						className={`mb-3 ${HEADING} ${find.isOpen ? "max-desk:sr-only" : ""}`}
					>
						Prices
					</h1>
					<FindBox find={find} />
				</div>
				{/* Until the browser says how wide it is, this is a phone's answer. */}
				<div
					className={`files-list ${view && isDesk === null ? "desk:invisible" : ""}`}
				>
					{view && (
						<FindResults
							view={view}
							book={book}
							find={find}
							isBeside={isBeside}
						/>
					)}
					{isDesk === null && !view && (
						<PaperWaiting className="hidden desk:block" />
					)}
					{isBeside && (!view || view.kind === "ideas") && (
						<PriceList book={book} />
					)}
				</div>
			</section>
			<div className={`pane ${find.isOpen ? "max-desk:hidden" : ""}`}>
				{isBeside && hit ? (
					<FoundAnswer hit={hit} book={book} />
				) : (
					<Overview book={book} />
				)}
			</div>
			<PriceSheets book={book} hit={hit} />
		</main>
	);
}

/** What the prices say by themselves, before anything is looked for. */
function Overview({ book }: { book: PriceBook }) {
	const comparisons = useMemo(() => compareStores(book), [book]);
	const changes = useMemo(() => findChanges(book), [book]);
	return (
		<div className="aisles">
			<Market book={book} comparisons={comparisons} />
			<Changes changes={changes} />
			<AllPrices book={book} />
			<SheetLink
				sheet={sheetId({ kind: "rules" })}
				className="price-rules press-ink flex min-h-12 items-center justify-self-center rounded-key px-4 font-medium text-ink"
			>
				How prices are compared
			</SheetLink>
		</div>
	);
}

export function ErrorBoundary() {
	return <PageFailed page="Prices" title="Couldn't load your prices" />;
}
