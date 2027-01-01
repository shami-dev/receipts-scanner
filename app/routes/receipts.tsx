import { useEffect } from "react";
import {
	data,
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
import {
	CategoryPicks,
	SearchBox,
	SearchIdeas,
	useFind,
} from "~/components/receipts/find-receipts";
import {
	PaperSlip,
	ShowNext,
	YearSlip,
} from "~/components/receipts/paper-slip";
import { FlashToast } from "~/components/ui/flash-toast";
import { onlyHashChanges, pagePathname } from "~/lib/app-shell";
import { userContext } from "~/lib/context";
import { isDemoUser } from "~/lib/demo.server";
import { readFlash } from "~/lib/flash.server";
import { dayOf, periodAge, periodName } from "~/lib/insights/period";
import { withLoaderCache } from "~/lib/loader-cache";
import { getInsightReceiptsForUser } from "~/lib/receipts.server";
import {
	isSameList,
	moreHref,
	openReceiptId,
	readListRequest,
	receiptHref,
	receiptsPeriodHref,
} from "~/lib/receipts-link";
import {
	buildReceiptsList,
	type ListView,
	monthsOf,
	searchIdeas,
	searchLabel,
} from "~/lib/receipts-list";
import { purgeLater } from "~/lib/review-outcome.server";

import type { Route } from "./+types/receipts";

const LIST = "/receipts";
/** From here the list and a receipt lie beside each other (`desk`). */
const SIDE_BY_SIDE = "(width >= 62.5rem)";

/**
 * Every receipt, a month at a time (`?period=2026-12`), a year as its months,
 * or what a search finds. One receipt opens over it on a phone and beside it
 * from 1000px (`receipts.$id.tsx`).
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
			/** What the search box says. */
			searched:
				searchLabel(receipts, asked) ??
				(asked.search ? (searchParams.get("q")?.trim() ?? "") : ""),
			ideas: searchIdeas(receipts),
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
	return !isOpening && !onlyHashChanges(args) && args.defaultShouldRevalidate;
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
	searched,
	ideas,
	openReceipt,
}: Omit<Route.ComponentProps["loaderData"], "view" | "toast"> & {
	view: ListView;
	openReceipt: React.ReactElement | null;
}) {
	const find = useFind(searched);
	const { sheet, close } = useOpenSheet();
	const isLoading = useIsAnotherList();
	useFirstOpen(openReceipt === null && !find.isOffering ? view.first : null);
	const isSearching = view.kind === "search" || find.isOffering;
	const period = view.kind === "search" ? null : view.period;
	const age = period && periodAge(period, today);
	const Heading = openReceipt ? "h2" : "h1";
	return (
		<div
			className="files-page -mx-3 -my-4 sm:-mx-4"
			data-open={openReceipt !== null || undefined}
			data-beside={view.first !== null || undefined}
		>
			<section className="files" aria-labelledby="receipts-title">
				<div className="files-head">
					<div className="mb-3 flex min-h-11 items-center justify-between gap-2">
						<Heading id="receipts-title" className={HEADING}>
							Receipts
						</Heading>
						{period && !isSearching && (
							<PeriodButton>
								{age === "Earlier" || age === "Later" || !age
									? periodName(period, today)
									: age}
							</PeriodButton>
						)}
					</div>
					<SearchBox find={find} />
				</div>
				<div aria-busy={isLoading} className="files-list">
					{find.isOffering ? (
						<SearchIdeas ideas={ideas} />
					) : (
						<List view={view} today={today} searched={searched} />
					)}
				</div>
			</section>
			{openReceipt ?? <div className="files-blank" aria-hidden />}
			{sheet === "period" && (
				<PeriodSheet
					current={period ?? ""}
					months={months}
					today={today}
					hrefOf={receiptsPeriodHref}
					onClose={close}
				/>
			)}
		</div>
	);
}

function List({
	view,
	today,
	searched,
}: {
	view: ListView;
	today: number;
	searched: string;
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
	const next = "next" in view ? view.next : null;
	return (
		<>
			{view.kind === "search" && <CategoryPicks picks={view.picks} />}
			{view.kind === "search" && view.slips.length === 0 ? (
				<NothingFound searched={searched} hasPicks={view.picks.length > 0} />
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
			{view.kind !== "search" && !next && (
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

function NothingFound({
	searched,
	hasPicks,
}: {
	searched: string;
	hasPicks: boolean;
}) {
	return (
		<div className="px-3 py-10 text-center">
			<FoodPicture name="bag" className="mx-auto mb-3 size-16" />
			<h2 className="wrap-anywhere text-balance font-semibold text-ink text-xl">
				{`No “${searched}” on your receipts`}
			</h2>
			<p className="mx-auto mt-1 max-w-80 text-balance">
				{hasPicks
					? "No store or product has that name. Pick a category above to see what's in it."
					: "Check the spelling, or try a shorter word."}
			</p>
		</div>
	);
}

/** Whether another month or search is on its way: this one stays, dimmed. */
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
	const { hash, state } = useLocation();
	useEffect(() => {
		if (!id || !isIdle || hash || !matchMedia(SIDE_BY_SIDE).matches) return;
		// `state` tells the search box that this came of its own search.
		navigate(receiptHref(id, params), {
			replace: true,
			state,
			preventScrollReset: true,
		});
	}, [id, isIdle, hash, state, params, navigate]);
}

export function ErrorBoundary() {
	return <PageFailed page="Receipts" title="Couldn't load your receipts" />;
}
