import { data, Link, useNavigation, useSearchParams } from "react-router";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { buildRangeButtonLabel } from "~/components/dashboard/date-range/presets";
import { XIcon } from "~/components/icons";
import {
	CategoryPicks,
	ReceiptsSearchBox,
} from "~/components/receipts/receipts-search-box";
import { ItemSummary } from "~/components/review/item-summary";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { FlashToast } from "~/components/ui/flash-toast";
import { FileThumb } from "~/components/upload/file-thumb";
import { receiptThumbnailUrl } from "~/lib/cloudinary.server";
import { userContext } from "~/lib/context";
import {
	getAllTimeRange,
	monthKeyOf,
	RANGE_IDS,
	resolveDateRange,
} from "~/lib/date-range";
import { isDemoUser } from "~/lib/demo.server";
import { demoPictureUrl } from "~/lib/demo-picture.server";
import { fileTypeFromContentType } from "~/lib/file-type";
import { readFlash } from "~/lib/flash.server";
import { describeCount, formatCurrency, formatReceiptDate } from "~/lib/format";
import { formatLinePrice, lineDiscountCents } from "~/lib/line-discount";
import { withLoaderCache } from "~/lib/loader-cache";
import { pricePerMeasureText } from "~/lib/pack-size";
import { purchaseDetails } from "~/lib/quantity-label";
import { CATEGORY_DISPLAY_NAMES } from "~/lib/receipt-taxonomy";
import {
	getFirstReceiptDateForUser,
	getItemsForUser,
	getProductTypeName,
	getReceiptMonthSubtotalsForUser,
	getSearchRowsForUser,
	listReceiptsForUser,
	RECEIPTS_PAGE_SIZE,
	type ReceiptDetailItem,
	type ReceiptListFilter,
	type ReceiptListRow,
	storeIdsForUser,
} from "~/lib/receipts.server";
import {
	MAX_RECEIPT_PAGES,
	parsePagesParam,
	receiptHref,
	withParams,
} from "~/lib/receipts-link";
import {
	categoryPicks,
	type MonthTotal,
	type ReceiptsSearch,
	readReceiptsSearch,
	searchReceipts,
	subcategoryName,
} from "~/lib/receipts-search";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { savedItemToExtraction } from "~/lib/saved-receipt-draft";
import { chainOf } from "~/lib/store-chain";

import type { Route } from "./+types/receipts";

/** The list's row shape once serialised for the client — a plain ISO date and a resolved thumbnail URL, not the server row's `Date` and content-type. */
interface ReceiptRow {
	id: string;
	storeName: string;
	transactionDateIso: string;
	monthKey: string;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	thumbnailUrl: string | null;
	/** The items a search found on this receipt, the first few of them. */
	found: FoundItem[];
	/** How many more it found than `found` holds. */
	moreFound: number;
}

/** An item found, as `ItemSummary` prints it. */
interface FoundItem {
	id: string;
	title: string;
	printedName: string;
	priceText: string;
	discountText?: string;
	priceDetails: string[];
}

/** Under one receipt. A category can cover most of a big shop. */
const MAX_FOUND_SHOWN = 5;

function toFoundItem(saved: ReceiptDetailItem, currency: string): FoundItem {
	const item = savedItemToExtraction(saved);
	const printedName = item.rawName.trim();
	// The receipt page leaves this off an item sold by weight. Here the price
	// is what was searched for, to hold against another store's.
	const perMeasure = isMeasuredUnit(item.unit)
		? pricePerMeasureText(item, currency)
		: undefined;
	return {
		id: saved.id,
		title: item.productType.trim() || printedName,
		printedName,
		...formatLinePrice(item.totalPriceCents, lineDiscountCents(item), currency),
		priceDetails: [
			...purchaseDetails(item, currency),
			...(perMeasure ? [perMeasure] : []),
		],
	};
}

function toReceiptRow(
	row: ReceiptListRow,
): Omit<ReceiptRow, "found" | "moreFound"> {
	const fileType =
		row.sourcePublicId && row.sourceContentType
			? fileTypeFromContentType(row.sourceContentType)
			: null;
	return {
		id: row.id,
		storeName: row.storeName,
		transactionDateIso: row.transactionDate.toISOString(),
		monthKey: monthKeyOf(row.transactionDate),
		totalPaidCents: row.totalPaidCents,
		currency: row.currency,
		itemCount: row.itemCount,
		thumbnailUrl:
			row.sourcePublicId && fileType
				? receiptThumbnailUrl(row.sourcePublicId, fileType)
				: demoPictureUrl(row),
	};
}

/** Everything the page shows of the receipts it lists, bar the filters. */
interface Listing {
	rows: ReceiptRow[];
	hasMore: boolean;
	/** Over the whole filtered set, not just the pages below. */
	months: MonthTotal[];
	totalCents: number;
	receiptCount: number;
	itemCount: number;
	/** What `months` and `totalCents` add up; see `SearchResults.counts`. */
	counts: "items" | "receipts";
	picks: ReturnType<typeof categoryPicks>;
}

/** The plain list: every receipt the filter covers. */
async function listReceipts(
	userId: string,
	filter: ReceiptListFilter,
	pages: number,
): Promise<Listing> {
	// The month subtotals cover the whole filtered set, independent of the
	// pages listed — a header must read right even before "Load more" has pulled
	// that month's later receipts in, and the two together give the page total
	// for free instead of a third query.
	const [list, subtotals] = await Promise.all([
		listReceiptsForUser(userId, { ...filter, pages }),
		getReceiptMonthSubtotalsForUser(userId, filter),
	]);
	const receiptCount = subtotals.reduce((sum, m) => sum + m.receiptCount, 0);
	return {
		rows: list.rows.map((row) => ({
			...toReceiptRow(row),
			found: [],
			moreFound: 0,
		})),
		hasMore: list.hasMore,
		months: subtotals.map(({ monthKey, receiptCount: count, totalCents }) => ({
			monthKey,
			count,
			totalCents,
		})),
		totalCents: subtotals.reduce((sum, m) => sum + m.totalCents, 0),
		receiptCount,
		itemCount: 0,
		counts: "receipts",
		picks: [],
	};
}

/** The receipts a search finds, each with the items it found there. */
async function listSearchResults(
	userId: string,
	filter: ReceiptListFilter,
	pages: number,
	search: ReceiptsSearch,
): Promise<Listing> {
	const searchRows = await getSearchRowsForUser(userId, filter);
	const results = searchReceipts(searchRows, search);
	// Both queries only read what the pages on screen show.
	const shownIds = results.receiptIds.slice(0, pages * RECEIPTS_PAGE_SIZE);
	const shownItemIds = shownIds.flatMap(
		(id) => results.itemIds.get(id)?.slice(0, MAX_FOUND_SHOWN) ?? [],
	);
	const [list, items] = await Promise.all([
		listReceiptsForUser(userId, { receiptIds: shownIds, pages }),
		getItemsForUser(userId, shownItemIds),
	]);
	const itemById = new Map(items.map((item) => [item.id, item]));
	return {
		rows: list.rows.map((row) => {
			const ids = results.itemIds.get(row.id) ?? [];
			const found = ids.slice(0, MAX_FOUND_SHOWN).flatMap((id) => {
				const item = itemById.get(id);
				return item ? [toFoundItem(item, row.currency)] : [];
			});
			return {
				...toReceiptRow(row),
				found,
				moreFound: Math.max(0, ids.length - MAX_FOUND_SHOWN),
			};
		}),
		hasMore: results.receiptIds.length > shownIds.length,
		months: results.months,
		totalCents: results.totalCents,
		receiptCount: results.receiptIds.length,
		itemCount: results.itemCount,
		counts: results.counts,
		picks: categoryPicks(search, searchRows),
	};
}

/**
 * Going back to the list — from a receipt, or after a search — shows the copy
 * loaded moments ago rather than asking the server again; see
 * `withLoaderCache`. The toast is dropped from the stored copy so it only
 * shows the first time.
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

export function meta() {
	return [{ title: "Receipts · Receipts Scanner" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = context.get(userContext);
	const url = new URL(request.url);
	// "Receipt deleted", from the detail page's delete — which can land on the
	// empty state below when it removed the last one. Independent of the
	// no-receipts check below, so both run concurrently.
	const [{ toast, headers }, firstReceiptDate] = await Promise.all([
		readFlash(request),
		getFirstReceiptDateForUser(user.id),
	]);
	// No receipts on record at all: nothing to search or filter, so the route
	// short-circuits to the same empty state the dashboard shows for the same
	// reason (see `DashboardEmptyState`'s doc comment).
	if (firstReceiptDate === null) {
		return data({ ready: false as const, toast }, { headers });
	}

	const rawRange = url.searchParams.get("range") ?? "3months";
	// A hand-edited `?range=` must not leak into `rangeParam`.
	const rangeParam = RANGE_IDS.has(rawRange) ? rawRange : "3months";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";
	const chain = url.searchParams.get("chain") ?? "";
	const query = url.searchParams.get("q") ?? "";
	const pages = parsePagesParam(url.searchParams.get("pages"));

	const requested = readReceiptsSearch(url.searchParams);

	// A stale or hand-edited id resolves to no name; that is read as "ignore
	// this filter" rather than a 404 — see `getProductTypeName`'s doc comment.
	//
	// `?chain=` (a "By store" dashboard link) narrows a search typed after
	// arriving from it. Resolved over this user's own stores, as `chainOf` is a
	// JS function SQLite can't run. Neither depends on the other, so they run
	// concurrently.
	const [productTypeName, storeIds] = await Promise.all([
		requested?.productTypeId
			? getProductTypeName(
					requested.productTypeId,
					isDemoUser(user) ? user.id : undefined,
				)
			: null,
		chain
			? storeIdsForUser(
					user.id,
					(store) => chainOf(store.name, store.address) === chain,
				)
			: undefined,
	]);
	let search = requested;
	if (requested?.productTypeId && productTypeName === null) {
		const rest = new URLSearchParams(url.searchParams);
		rest.delete("productType");
		search = readReceiptsSearch(rest);
	}

	const now = new Date();
	const {
		from,
		to,
		label: rangeLabel,
	} = rangeParam === "all-time"
		? getAllTimeRange(firstReceiptDate, now)
		: resolveDateRange(rangeParam, fromParam, toParam, now);

	const filter = { from, to, storeIds };
	const listing = search
		? await listSearchResults(user.id, filter, pages, search)
		: await listReceipts(user.id, filter, pages);

	return data(
		{
			ready: true as const,
			toast,
			...listing,
			pages,
			// At the ceiling, a further "Load more" would only clamp back to it.
			hasMore: listing.hasMore && pages < MAX_RECEIPT_PAGES,
			rangeParam,
			rangeButtonLabel: buildRangeButtonLabel(rangeParam, rangeLabel),
			customFrom: rangeParam === "custom" ? fromParam : "",
			customTo: rangeParam === "custom" ? toParam : "",
			chain: chain || null,
			query,
			searching: search !== null,
			categoryName: search?.categoryId
				? CATEGORY_DISPLAY_NAMES[search.categoryId]
				: null,
			subcategoryName: subcategoryName(search?.subcategoryId),
			productTypeName,
		},
		{ headers },
	);
}

type ReadyData = Extract<Route.ComponentProps["loaderData"], { ready: true }>;

/** "September 2026" from a `YYYY-MM` key, read in UTC so no viewer's timezone can roll it onto a neighbouring month. */
function monthLabelFromKey(monthKey: string): string {
	const [year, month] = monthKey.split("-").map(Number);
	return formatReceiptDate(new Date(Date.UTC(year, month - 1, 1)), {
		weekday: undefined,
		day: undefined,
		month: "long",
	});
}

/** A removable filter, from a dashboard link or a category pick — "Store: Continente ×". The `×` is a link to the same list without `param`. */
function FilterChip({ label, param }: { label: string; param: string }) {
	const [searchParams] = useSearchParams();
	return (
		<span className="inline-flex items-center gap-1 rounded-field bg-track py-1 pr-1 pl-2 text-base-content/80 text-sm">
			{label}
			<Link
				to={`/receipts?${withParams(searchParams, { [param]: null })}`}
				replace
				aria-label={`Remove filter: ${label}`}
				className="focus-ring rounded-field p-0.5 hover:bg-base-content/10"
			>
				<XIcon aria-hidden="true" className="h-3 w-3" />
			</Link>
		</span>
	);
}

/** The items a search found on a receipt, each with what was paid for it. */
function FoundItems({ row }: { row: ReceiptRow }) {
	return (
		<ul className="flex flex-col gap-3 border-hairline border-l pl-4">
			{row.found.map(({ id, ...item }) => (
				<li key={id} className="flex">
					<ItemSummary {...item} categoryPath="" />
				</li>
			))}
			{row.moreFound > 0 && (
				<li className="text-base-content/70 text-sm">
					{row.moreFound} more on this receipt
				</li>
			)}
		</ul>
	);
}

function ReceiptRowItem({ row }: { row: ReceiptRow }) {
	const [searchParams] = useSearchParams();
	return (
		<li>
			<Link
				to={receiptHref(row.id, searchParams)}
				prefetch="intent"
				className="focus-ring flex flex-col gap-3 px-5 py-3 hover:bg-base-200/40"
			>
				<div className="flex items-center gap-3">
					<FileThumb size="md" thumbnailUrl={row.thumbnailUrl} />
					<div className="min-w-0 flex-1">
						<p className="truncate font-medium">{row.storeName}</p>
						<p className="text-base-content/70 text-sm">
							{formatReceiptDate(row.transactionDateIso, { year: undefined })} ·{" "}
							{describeCount(row.itemCount, "item")}
						</p>
					</div>
					<span className="shrink-0 font-mono font-semibold tabular-nums">
						{formatCurrency(row.totalPaidCents, row.currency)}
					</span>
				</div>
				{row.found.length > 0 && <FoundItems row={row} />}
			</Link>
		</li>
	);
}

/** Rows grouped by month, in the order the (already newest-first) rows arrive — so the group order always matches the list order without a separate sort. */
function groupRowsByMonth(
	rows: ReceiptRow[],
): { monthKey: string; rows: ReceiptRow[] }[] {
	const groups: { monthKey: string; rows: ReceiptRow[] }[] = [];
	for (const row of rows) {
		const last = groups.at(-1);
		if (last && last.monthKey === row.monthKey) {
			last.rows.push(row);
		} else {
			groups.push({ monthKey: row.monthKey, rows: [row] });
		}
	}
	return groups;
}

function ReceiptsReady({ data }: { data: ReadyData }) {
	const [searchParams] = useSearchParams();
	const navigation = useNavigation();
	const {
		rows,
		pages,
		hasMore,
		rangeParam,
		rangeButtonLabel,
		customFrom,
		customTo,
		chain,
		query,
		searching,
		months,
		totalCents,
		receiptCount,
		itemCount,
		counts,
		picks,
		categoryName,
		subcategoryName,
		productTypeName,
	} = data;

	function presetHref(range: string) {
		return `?${withParams(searchParams, { range })}`;
	}

	const customRangeParams = withParams(searchParams, {
		range: null,
		from: null,
		to: null,
	});

	// "Load more" asks for one page more — the loader re-reads pages 1..N+1, so
	// what's on screen always matches the URL (refresh, Back, a shared link).
	const loadMoreSearch = `?${withParams(searchParams, { pages: String(pages + 1) })}`;
	const loadingMore =
		navigation.state === "loading" &&
		navigation.location.pathname === "/receipts" &&
		navigation.location.search === loadMoreSearch;

	const totalByMonth = new Map(months.map((m) => [m.monthKey, m]));
	const countNoun = counts === "items" ? "item" : "receipt";
	const groups = groupRowsByMonth(rows);

	return (
		<div className="mx-auto max-w-3xl">
			{(chain || productTypeName || categoryName || subcategoryName) && (
				<div className="mb-3 flex flex-wrap items-center gap-2">
					{/* These two are the dashboard's own links; a category is
					    picked on this page. */}
					{(chain || productTypeName) && (
						<Link
							to="/dashboard"
							className="focus-ring text-link text-base-content/70 text-sm"
						>
							Back to dashboard
						</Link>
					)}
					{chain && <FilterChip label={`Store: ${chain}`} param="chain" />}
					{categoryName && (
						<FilterChip label={`Category: ${categoryName}`} param="category" />
					)}
					{subcategoryName && (
						<FilterChip
							label={`Subcategory: ${subcategoryName}`}
							param="subcategory"
						/>
					)}
					{productTypeName && (
						<FilterChip
							label={`Product type: ${productTypeName}`}
							param="productType"
						/>
					)}
				</div>
			)}

			<header className="mb-4">
				<h1 className="font-semibold text-2xl tracking-tight">Receipts</h1>
				<p className="text-base-content/70 text-sm">
					{searching && receiptCount === 0 ? (
						"No matches"
					) : (
						<>
							{counts === "items" && `${describeCount(itemCount, "item")} on `}
							{describeCount(receiptCount, "receipt")} ·{" "}
							{formatCurrency(totalCents)}
							{!searching && " in this period"}
						</>
					)}
				</p>
			</header>

			<div className="mb-4 flex flex-wrap gap-2">
				<ReceiptsSearchBox query={query} />
				<DateRangePicker
					activeId={rangeParam}
					buttonLabel={rangeButtonLabel}
					customFrom={customFrom}
					customTo={customTo}
					presetHref={presetHref}
					customRangeParams={customRangeParams}
				/>
			</div>

			<CategoryPicks picks={picks} />

			{groups.length > 0 ? (
				<div className="rounded-box border border-hairline">
					{groups.map((group) => {
						const total = totalByMonth.get(group.monthKey);
						return (
							<div key={group.monthKey}>
								<div className="flex items-baseline justify-between border-hairline-soft border-b bg-base-200/40 px-5 py-2 text-base-content/70 text-sm">
									<span>{monthLabelFromKey(group.monthKey)}</span>
									{total && (
										<span>
											{describeCount(total.count, countNoun)} ·{" "}
											{formatCurrency(total.totalCents)}
										</span>
									)}
								</div>
								<ul className="divide-y divide-hairline-soft">
									{group.rows.map((row) => (
										<ReceiptRowItem key={row.id} row={row} />
									))}
								</ul>
							</div>
						);
					})}
					{hasMore && (
						<div className="border-hairline border-t px-5 py-4">
							<Link
								to={`/receipts${loadMoreSearch}`}
								preventScrollReset
								replace
								className="btn btn-block btn-ghost btn-sm"
							>
								{loadingMore ? "Loading…" : "Load more"}
							</Link>
						</div>
					)}
				</div>
			) : (
				<div className="flex flex-col items-center gap-2 rounded-box border border-hairline px-5 py-10 text-center text-base-content/70">
					<p className="text-pretty">
						{searching
							? picks.length > 0
								? "No store or product has that name. Pick a category above to see what's in it."
								: rangeParam === "all-time"
									? "Nothing you've bought matches this search."
									: "Nothing matches this search in this period."
							: chain
								? "No receipts match these filters."
								: "No receipts in this period."}
					</p>
					{searching && rangeParam !== "all-time" && (
						<Link
							to={presetHref("all-time")}
							className="focus-ring text-link text-sm"
						>
							Search all time
						</Link>
					)}
				</div>
			)}
		</div>
	);
}

export default function Receipts({ loaderData }: Route.ComponentProps) {
	if (!loaderData.ready) {
		return (
			<>
				<DashboardEmptyState />
				<FlashToast toast={loaderData.toast} />
			</>
		);
	}
	return (
		<>
			<ReceiptsReady data={loaderData} />
			<FlashToast toast={loaderData.toast} />
		</>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Couldn't load your receipts"
			description="Your receipts are safe — only this page failed to load. Try again in a moment."
			to="/receipts"
			label="Reload receipts"
		/>
	);
}
