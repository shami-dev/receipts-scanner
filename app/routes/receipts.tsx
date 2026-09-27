import { useEffect, useRef, useState } from "react";
import {
	data,
	Form,
	Link,
	useNavigation,
	useSearchParams,
	useSubmit,
} from "react-router";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { buildRangeButtonLabel } from "~/components/dashboard/date-range/presets";
import { MagnifyingGlassIcon, XIcon } from "~/components/icons";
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
import { fileTypeFromContentType } from "~/lib/file-type";
import { readFlash } from "~/lib/flash.server";
import { describeCount, formatCurrency, formatReceiptDate } from "~/lib/format";
import { withLoaderCache } from "~/lib/loader-cache";
import {
	getFirstReceiptDateForUser,
	getProductTypeMatchTotals,
	getProductTypeName,
	getReceiptMonthSubtotalsForUser,
	listReceiptsForUser,
	type ReceiptListMatchedLine,
	type ReceiptListRow,
	type ReceiptMonthSubtotal,
	storeIdsForUser,
} from "~/lib/receipts.server";
import {
	MAX_RECEIPT_PAGES,
	parsePagesParam,
	withParams,
} from "~/lib/receipts-link";
import { chainOf } from "~/lib/store-chain";
import { normalizeStoreName } from "~/lib/store-name";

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
	/** Only present with a `?productType=` filter — the printed lines that matched it. */
	matchedLines?: ReceiptListMatchedLine[];
}

function toReceiptRow(row: ReceiptListRow): ReceiptRow {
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
				: null,
		matchedLines: row.matchedLines,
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
	const storeQuery = url.searchParams.get("store") ?? "";
	const pages = parsePagesParam(url.searchParams.get("pages"));

	// A stale or hand-edited id resolves to no name; that is read as "ignore
	// this filter" rather than a 404 — see `getProductTypeName`'s doc comment.
	const productTypeIdParam = url.searchParams.get("productType") || undefined;

	// `?chain=` (a "By store" dashboard link) and `?store=` (this page's own
	// search box) can both be set at once, so a search typed after arriving
	// from a chain link narrows within it rather than replacing it. Resolved
	// once, over this user's own stores — `chainOf`/`normalizeStoreName` are JS
	// functions SQLite cannot run.
	const normalizedStoreQuery = normalizeStoreName(storeQuery.trim());

	// Neither depends on the other, so they run concurrently.
	const [productTypeName, storeIds] = await Promise.all([
		productTypeIdParam ? getProductTypeName(productTypeIdParam) : null,
		chain || normalizedStoreQuery
			? storeIdsForUser(user.id, (name) => {
					if (chain && chainOf(name) !== chain) return false;
					if (
						normalizedStoreQuery &&
						!normalizeStoreName(name).includes(normalizedStoreQuery)
					)
						return false;
					return true;
				})
			: undefined,
	]);
	const productTypeId =
		productTypeName !== null ? productTypeIdParam : undefined;

	const now = new Date();
	const {
		from,
		to,
		label: rangeLabel,
	} = rangeParam === "all-time"
		? getAllTimeRange(firstReceiptDate, now)
		: resolveDateRange(rangeParam, fromParam, toParam, now);

	const filter = {
		from,
		to,
		storeIds,
		productTypeId,
	};

	// The month subtotals cover the whole filtered set, independent of the pages
	// below — a header must read right even before "Load more" has pulled that
	// month's later receipts in, and the two together give the page total for
	// free instead of a third query.
	const [list, monthSubtotals, productTypeMatch] = await Promise.all([
		listReceiptsForUser(user.id, { ...filter, pages }),
		getReceiptMonthSubtotalsForUser(user.id, filter),
		productTypeId
			? getProductTypeMatchTotals(user.id, { ...filter, productTypeId })
			: null,
	]);

	const totalCents = monthSubtotals.reduce((sum, m) => sum + m.totalCents, 0);
	const receiptCount =
		productTypeMatch?.receiptCount ??
		monthSubtotals.reduce((sum, m) => sum + m.receiptCount, 0);

	return data(
		{
			ready: true as const,
			toast,
			rows: list.rows.map(toReceiptRow),
			pages,
			// At the ceiling, a further "Load more" would only clamp back to it.
			hasMore: list.hasMore && pages < MAX_RECEIPT_PAGES,
			monthSubtotals,
			totalCents,
			receiptCount,
			rangeParam,
			rangeButtonLabel: buildRangeButtonLabel(rangeParam, rangeLabel),
			customFrom: rangeParam === "custom" ? fromParam : "",
			customTo: rangeParam === "custom" ? toParam : "",
			chain: chain || null,
			storeQuery,
			productTypeId: productTypeId ?? null,
			productTypeName,
			itemCount: productTypeMatch?.lineCount ?? 0,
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

/** A removable filter, arrived at from a dashboard link — "Store: Continente ×". The `×` is a link to the same list without `param`. */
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

/**
 * The store search: a GET form carrying the rest of the query as hidden
 * fields, submitted 300ms after typing stops (or on Enter). The input is
 * uncontrolled — the URL owns its value — and is remounted through `key` only
 * when `?store=` changes by something other than this form's own submit
 * (Back/forward, a nav link to bare `/receipts`). Remounting on its own submit
 * would drop focus mid-typing.
 */
function StoreSearch({ storeQuery }: { storeQuery: string }) {
	const [searchParams] = useSearchParams();
	const submit = useSubmit();
	const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
	// Adjusted during render rather than in an effect: `seen` is the last
	// `?store=` this render knew, `submitted` the one this form last sent.
	const [seen, setSeen] = useState(storeQuery);
	const [submitted, setSubmitted] = useState<string | null>(null);
	const [inputKey, setInputKey] = useState(0);
	if (storeQuery !== seen) {
		setSeen(storeQuery);
		if (storeQuery !== submitted) setInputKey((key) => key + 1);
	}
	// Cleared whenever it matches, not only when `?store=` changes: a submit of
	// the value already in the URL changes nothing, and a `submitted` left set
	// by it would later mistake a Back to that value for this form's own echo.
	if (submitted !== null && storeQuery === submitted) setSubmitted(null);

	useEffect(() => () => clearTimeout(debounce.current), []);

	function submitStore(form: HTMLFormElement) {
		clearTimeout(debounce.current);
		const value = new FormData(form).get("store");
		setSubmitted(typeof value === "string" ? value : "");
	}

	return (
		<Form
			method="get"
			action="/receipts"
			replace
			role="search"
			className="flex flex-1"
			onSubmit={(event) => submitStore(event.currentTarget)}
		>
			{[...withParams(searchParams, { store: null })].map(([name, value]) => (
				<input
					key={`${name}=${value}`}
					type="hidden"
					name={name}
					value={value}
				/>
			))}
			<label className="input input-bordered input-sm flex flex-1 items-center gap-2">
				<MagnifyingGlassIcon
					className="h-4 w-4 text-base-content/50"
					aria-hidden="true"
				/>
				<input
					key={inputKey}
					type="search"
					name="store"
					className="grow"
					placeholder="Search by store…"
					aria-label="Search by store"
					defaultValue={storeQuery}
					onChange={(event) => {
						const form = event.currentTarget.form;
						if (!form) return;
						clearTimeout(debounce.current);
						debounce.current = setTimeout(() => {
							submitStore(form);
							submit(form, { replace: true });
						}, 300);
					}}
				/>
			</label>
		</Form>
	);
}

/** The printed lines a `?productType=` filter matched on this receipt — what a
 *  misread looks like, under the row it happened on. */
function MatchedLines({
	lines,
	currency,
}: {
	lines: ReceiptListMatchedLine[];
	currency: string;
}) {
	return (
		<ul className="mt-1 flex flex-col gap-0.5 pl-1">
			{lines.map((line, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a receipt's lines carry no id of their own, and this list never reorders under its parent
				<li key={i} className="flex items-baseline gap-1.5 text-sm">
					<span aria-hidden="true" className="text-base-content/50">
						└
					</span>
					<span className="min-w-0 truncate text-base-content/80">
						{line.rawName}
					</span>
					<span className="shrink-0 text-base-content/70">
						×{line.quantity} · {formatCurrency(line.totalPriceCents, currency)}
					</span>
				</li>
			))}
		</ul>
	);
}

function ReceiptRowItem({ row }: { row: ReceiptRow }) {
	return (
		<li>
			<Link
				to={`/receipts/${row.id}`}
				prefetch="intent"
				className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-base-200/40"
			>
				<FileThumb size="md" thumbnailUrl={row.thumbnailUrl} />
				<div className="min-w-0 flex-1">
					<p className="truncate font-medium">{row.storeName}</p>
					<p className="text-base-content/70 text-sm">
						{formatReceiptDate(row.transactionDateIso, { year: undefined })} ·{" "}
						{describeCount(row.itemCount, "item")}
					</p>
					{row.matchedLines && row.matchedLines.length > 0 && (
						<MatchedLines lines={row.matchedLines} currency={row.currency} />
					)}
				</div>
				<span className="shrink-0 font-mono font-semibold tabular-nums">
					{formatCurrency(row.totalPaidCents, row.currency)}
				</span>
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
		storeQuery,
		monthSubtotals,
		totalCents,
		receiptCount,
		productTypeName,
		itemCount,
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

	const subtotalByMonth = new Map<string, ReceiptMonthSubtotal>(
		monthSubtotals.map((m) => [m.monthKey, m]),
	);
	const groups = groupRowsByMonth(rows);

	return (
		<div className="mx-auto max-w-3xl">
			{(chain || productTypeName) && (
				<div className="mb-3 flex flex-wrap items-center gap-2">
					<Link
						to="/dashboard"
						className="focus-ring text-link text-base-content/70 text-sm"
					>
						Back to dashboard
					</Link>
					{chain && <FilterChip label={`Store: ${chain}`} param="chain" />}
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
					{productTypeName ? (
						<>
							{describeCount(itemCount, "item")} on{" "}
							{describeCount(receiptCount, "receipt")}
						</>
					) : (
						<>
							{describeCount(receiptCount, "receipt")} ·{" "}
							{formatCurrency(totalCents)} in this period
						</>
					)}
				</p>
			</header>

			<div className="mb-4 flex flex-wrap gap-2">
				<StoreSearch storeQuery={storeQuery} />
				<DateRangePicker
					activeId={rangeParam}
					buttonLabel={rangeButtonLabel}
					customFrom={customFrom}
					customTo={customTo}
					presetHref={presetHref}
					customRangeParams={customRangeParams}
				/>
			</div>

			{groups.length > 0 ? (
				<div className="rounded-box border border-hairline">
					{groups.map((group) => {
						const subtotal = subtotalByMonth.get(group.monthKey);
						return (
							<div key={group.monthKey}>
								<div className="flex items-baseline justify-between border-hairline-soft border-b bg-base-200/40 px-5 py-2 text-base-content/70 text-sm">
									<span>{monthLabelFromKey(group.monthKey)}</span>
									{subtotal && (
										<span>
											{describeCount(subtotal.receiptCount, "receipt")} ·{" "}
											{formatCurrency(subtotal.totalCents)}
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
				<p className="rounded-box border border-hairline px-5 py-10 text-center text-base-content/70">
					{storeQuery || chain || productTypeName
						? "No receipts match these filters."
						: "No receipts in this period."}
				</p>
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
