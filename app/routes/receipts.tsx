import { useEffect } from "react";
import {
	data,
	Link,
	type ShouldRevalidateFunctionArgs,
	useLocation,
	useNavigate,
	useNavigation,
	useOutlet,
	useSearchParams,
} from "react-router";
import { Pager, PeriodButton } from "~/components/dashboard/dashboard-stage";
import {
	FirstReceiptPoster,
	NoReceiptsInPeriod,
	PageFailed,
} from "~/components/dashboard/dashboard-states";
import { PeriodSheet } from "~/components/dashboard/period-sheet";
import { useOpenSheet } from "~/components/dashboard/sheet-link";
import { FoodPicture } from "~/components/food-picture";
import { FindBox } from "~/components/prices/find-box";
import {
	FindResults,
	FindWaiting,
	FoundAnswer,
} from "~/components/prices/find-results";
import { PriceSheets } from "~/components/prices/price-sheets";
import { useFind } from "~/components/prices/use-find";
import { usePriceBook } from "~/components/prices/use-price-book";
import { usePriceFinder } from "~/components/prices/use-price-finder";
import {
	PaperSlip,
	ShowNext,
	YearSlip,
} from "~/components/receipts/paper-slip";
import { FlashToast } from "~/components/ui/flash-toast";
import { isDeskNow, useIsDesk } from "~/hooks/use-is-desk";
import { onlyHashChanges, pagePathname } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { readFlash } from "~/lib/flash.server";
import { dayOf, periodAge, periodName } from "~/lib/insights/period";
import { withLoaderCache } from "~/lib/loader-cache";
import { onlyFindChanges } from "~/lib/prices/find-link";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";
import {
	isSameList,
	moreHref,
	narrowedHref,
	openReceiptId,
	readListRequest,
	receiptHref,
	receiptsPeriodHref,
} from "~/lib/receipts-link";
import {
	buildReceiptsList,
	type ListView,
	monthsOf,
	narrowedLabel,
} from "~/lib/receipts-list";
import { purgeLater } from "~/lib/review-outcome.server";

import type { Route } from "./+types/receipts";

const LIST = "/receipts";

/**
 * Every receipt, a month at a time (`?period=2026-12`), a year as its months,
 * or all there is of one store or product. One receipt opens over it on a phone
 * and beside it from 1000px (`receipts.$id.tsx`). Its search is the one on
 * Prices.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const isDemo = isDemoUser(user);
	const today = dayOf(new Date());
	const openId = openReceiptId(pagePathname(request.url));
	const [flash, receipts] = await Promise.all([
		// An open receipt reads its own: this page is behind it then.
		openId === null ? readFlash(request) : null,
		getInsightReceiptsForUser(user.id),
	]);
	// What was deleted a while ago, had the server been stopped in between.
	if (!isDemo) purgeLater(user.id);

	const { searchParams } = new URL(request.url);
	const asked = readListRequest(searchParams);
	return data(
		{
			view: buildReceiptsList(
				receipts,
				{ ...asked, openId: params.id ?? null, isDemo },
				today,
			),
			months: monthsOf(receipts),
			today,
			/** The store or product the list is of, if it isn't all of it. */
			narrowedTo: narrowedLabel(receipts, asked) ?? "",
			toast: flash?.toast ?? null,
		},
		{ headers: flash?.headers },
	);
}

/**
 * Going back to the list shows the copy loaded moments ago rather than asking
 * the server again; see `withLoaderCache`. The toast is dropped from the stored
 * copy so it only shows the first time.
 */
export async function clientLoader({
	request,
	serverLoader,
}: Route.ClientLoaderArgs) {
	return withLoaderCache(request, serverLoader, {
		forget: (page) => ({ ...page, toast: null }),
	});
}
// Also on hydration, so the page the visit started on is cached too.
// `serverLoader()` returns the server-rendered data there without a request.
clientLoader.hydrate = true as const;

/**
 * Opening a receipt changes nothing about the list it was picked from, and
 * reading that anew would only hold the receipt up.
 */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs): boolean {
	const { currentUrl, nextUrl, formMethod } = args;
	const isOpening =
		formMethod === undefined &&
		openReceiptId(nextUrl.pathname) !== null &&
		currentUrl.pathname.startsWith(LIST) &&
		currentUrl.href !== nextUrl.href &&
		isSameList(currentUrl, nextUrl);
	return (
		!isOpening &&
		!onlyHashChanges(args) &&
		!onlyFindChanges(args) &&
		args.defaultShouldRevalidate
	);
}

/** Forward the loader's `Set-Cookie` on the document response too. */
export function headers({ loaderHeaders }: Route.HeadersArgs) {
	return loaderHeaders;
}

export function meta() {
	return [{ title: "Receipts · Receipts Scanner" }];
}

export default function Receipts({ loaderData }: Route.ComponentProps) {
	const { view, toast } = loaderData;
	const openReceipt = useOutlet();
	return (
		<>
			{view ? (
				<Files {...loaderData} view={view} openReceipt={openReceipt} />
			) : (
				<FirstReceipts />
			)}
			<FlashToast toast={toast} />
		</>
	);
}

/** Nothing saved yet: no list, no search and nothing to open. */
function FirstReceipts() {
	return (
		<main className="files-page -mx-3 -my-4 sm:-mx-4">
			<div className="files">
				<div className="mx-auto max-w-lg">
					<h1 className={HEADING}>Receipts</h1>
					<FirstReceiptPoster />
				</div>
			</div>
		</main>
	);
}

const HEADING =
	"flex min-h-11 items-center pl-1 font-semibold text-2xl text-ink tracking-tight";

function Files({
	view,
	months,
	today,
	narrowedTo,
	openReceipt,
}: Omit<Route.ComponentProps["loaderData"], "view" | "toast"> & {
	view: ListView;
	openReceipt: React.ReactElement | null;
}) {
	const find = useFind();
	const { sheet, close } = useOpenSheet();
	const [params] = useSearchParams();
	const navigate = useNavigate();
	const isLoading = useIsAnotherList();
	const isDesk = useIsDesk();
	const prices = usePriceBook(find.isOpen);
	// An edit stays in view, and the answer goes where a phone has it.
	const isBeside = isDesk === true && !params.has("edit");
	const found = usePriceFinder(prices.book, find, isBeside);
	const hit = found?.kind === "found" ? found.picked : null;
	const isAnswerBeside = isBeside && hit !== null;
	useFirstOpen(openReceipt === null && !find.isOpen ? view.first : null);
	const period = view.kind === "narrowed" ? null : view.period;
	const age = period && periodAge(period, today);
	const Heading = openReceipt ? "h2" : "h1";
	return (
		<main
			className="files-page -mx-3 -my-4 sm:-mx-4"
			data-finding={find.isOpen || undefined}
			data-open={(openReceipt !== null && !find.isOpen) || undefined}
			data-beside={view.first !== null || undefined}
		>
			<section className="files" aria-labelledby="receipts-title">
				<div className="files-head">
					<div
						className={`mb-3 flex min-h-11 items-center justify-between gap-2 ${find.isOpen ? "max-desk:sr-only" : ""}`}
					>
						<Heading id="receipts-title" className={HEADING}>
							Receipts
						</Heading>
						{period && !find.isOpen && (
							<PeriodButton>
								{age === "Earlier" || age === "Later" || !age
									? periodName(period, today)
									: age}
							</PeriodButton>
						)}
					</div>
					<FindBox
						find={find}
						label={narrowedTo}
						onForget={() => navigate(narrowedHref(params))}
					/>
				</div>
				{find.isOpen ? (
					<div className="files-list">
						{prices.book && found ? (
							<FindResults
								view={found}
								book={prices.book}
								find={find}
								isBeside={isBeside}
							/>
						) : (
							<FindWaiting
								hasFailed={prices.hasFailed}
								onTryAgain={prices.retry}
							/>
						)}
					</div>
				) : (
					<div aria-busy={isLoading} className="files-list">
						<List view={view} today={today} narrowedTo={narrowedTo} />
					</div>
				)}
			</section>
			{prices.book && hit && isAnswerBeside && (
				<div className="pane">
					<FoundAnswer hit={hit} book={prices.book} />
				</div>
			)}
			{/* Out of sight and not gone: closing the search has it as it was. */}
			<div
				className={
					isAnswerBeside
						? "hidden"
						: `contents ${find.isOpen ? "max-desk:hidden" : ""}`
				}
			>
				{openReceipt ?? <div className="files-blank" aria-hidden />}
			</div>
			{prices.book && find.isOpen && (
				<PriceSheets book={prices.book} hit={hit} />
			)}
			{sheet === "period" && (
				<PeriodSheet
					current={period ?? ""}
					months={months}
					today={today}
					hrefOf={receiptsPeriodHref}
					onClose={close}
				/>
			)}
		</main>
	);
}

function List({
	view,
	today,
	narrowedTo,
}: {
	view: ListView;
	today: number;
	narrowedTo: string;
}) {
	const [params] = useSearchParams();
	const { pathname } = useLocation();
	const pickedId = usePickedId();
	if (view.kind === "closed") {
		return (
			<div className="pt-4">
				<NoReceiptsInPeriod
					name={periodName(view.period, today)}
					nearest={view.nearest}
					nearestName={periodName(view.nearest, today)}
					hrefOf={receiptsPeriodHref}
				/>
			</div>
		);
	}
	const { tally } = view;
	const isNarrowed = view.kind === "narrowed";
	const next = "next" in view ? view.next : null;
	return (
		<>
			{isNarrowed && view.slips.length === 0 ? (
				<NothingLeft narrowedTo={narrowedTo} />
			) : (
				<>
					<p className="flex justify-between gap-2 px-1 py-3 font-medium">
						{tally.receipts}
						<b className="printed text-ink">{tally.total}</b>
					</p>
					{view.kind === "year" ? (
						<YearSlip rows={view.rows} />
					) : (
						view.slips.map((slip) => (
							<PaperSlip key={slip.key} slip={slip} pickedId={pickedId} />
						))
					)}
				</>
			)}
			{next && <ShowNext next={next} to={moreHref(pathname, params)} />}
			{view.kind !== "narrowed" && !next && (
				<Pager
					prev={view.prevPeriod}
					next={view.nextPeriod}
					today={today}
					hrefOf={receiptsPeriodHref}
				/>
			)}
		</>
	);
}

/** A link to a store or product whose last receipt has been deleted since. */
const NothingLeft = ({ narrowedTo }: { narrowedTo: string }) => (
	<div className="px-3 py-10 text-center">
		<FoodPicture name="bag" className="mx-auto mb-3 size-16" />
		<h2 className="wrap-anywhere text-balance font-semibold text-ink text-xl">
			{narrowedTo
				? `No receipts for “${narrowedTo}”`
				: "No receipts with this product"}
		</h2>
		<Link
			to={narrowedHref(new URLSearchParams())}
			className="press-ink mt-2 inline-flex min-h-12 items-center rounded-key px-4 font-medium text-ink"
		>
			See all receipts
		</Link>
	</div>
);

/** Whether another list is on its way: this one stays, dimmed. */
function useIsAnotherList(): boolean {
	const { state, location: next } = useNavigation();
	const { search } = useLocation();
	if (state !== "loading" || !next.pathname.startsWith(LIST)) return false;
	const url = (query: string) => new URL(query, "http://receipts.local");
	return !isSameList(url(search || "?"), url(next.search || "?"));
}

/** The receipt that is open, or on its way: a phone can take a moment. */
function usePickedId(): string | null {
	const location = useLocation();
	return openReceiptId((useNavigation().location ?? location).pathname);
}

/**
 * Where there is room for one beside the list, the latest receipt opens by
 * itself. Going back from it leaves the page, as it was never asked for.
 */
function useFirstOpen(id: string | null) {
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const isIdle = useNavigation().state === "idle";
	const { hash } = useLocation();
	useEffect(() => {
		if (!id || !isIdle || hash || !isDeskNow()) return;
		navigate(receiptHref(id, params), {
			replace: true,
			preventScrollReset: true,
		});
	}, [id, isIdle, hash, params, navigate]);
}

export function ErrorBoundary() {
	return <PageFailed page="Receipts" title="Couldn't load your receipts" />;
}
