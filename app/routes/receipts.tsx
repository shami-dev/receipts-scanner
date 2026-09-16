import { useEffect, useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { buildRangeButtonLabel } from "~/components/dashboard/date-range/presets";
import { MagnifyingGlassIcon, XIcon } from "~/components/icons";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Toast } from "~/components/ui/toast";
import { FileThumb } from "~/components/upload/file-thumb";
import { receiptThumbnailUrl } from "~/lib/cloudinary.server";
import {
	getAllTimeRange,
	monthKeyOf,
	RANGE_IDS,
	resolveDateRange,
} from "~/lib/date-range";
import { fileTypeFromContentType } from "~/lib/file-type";
import { describeCount, formatCurrency, formatDate } from "~/lib/format";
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
import { requireUser } from "~/lib/require-user.server";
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

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);
	const url = new URL(request.url);

	// No receipts on record at all: nothing to search or filter, so the route
	// short-circuits to the same empty state the dashboard shows for the same
	// reason (see `DashboardEmptyState`'s doc comment).
	const firstReceiptDate = await getFirstReceiptDateForUser(user.id);
	if (firstReceiptDate === null) {
		return { ready: false as const };
	}

	const rawRange = url.searchParams.get("range") ?? "3months";
	// A hand-edited `?range=` must not leak into `rangeParam`.
	const rangeParam = RANGE_IDS.has(rawRange) ? rawRange : "3months";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";
	const chain = url.searchParams.get("chain") ?? "";
	const storeQuery = url.searchParams.get("store") ?? "";
	const cursor = url.searchParams.get("cursor") || undefined;

	// A stale or hand-edited id resolves to no name; that is read as "ignore
	// this filter" rather than a 404 — see `getProductTypeName`'s doc comment.
	const productTypeIdParam = url.searchParams.get("productType") || undefined;
	const productTypeName = productTypeIdParam
		? await getProductTypeName(productTypeIdParam)
		: null;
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

	// `?chain=` (a "By store" dashboard link) and `?store=` (this page's own
	// search box) can both be set at once, so a search typed after arriving
	// from a chain link narrows within it rather than replacing it. Resolved
	// once, over this user's own stores — `chainOf`/`normalizeStoreName` are JS
	// functions SQLite cannot run.
	const normalizedStoreQuery = normalizeStoreName(storeQuery.trim());
	const storeIds =
		chain || normalizedStoreQuery
			? await storeIdsForUser(user.id, (name) => {
					if (chain && chainOf(name) !== chain) return false;
					if (
						normalizedStoreQuery &&
						!normalizeStoreName(name).includes(normalizedStoreQuery)
					)
						return false;
					return true;
				})
			: undefined;

	const filter = {
		from,
		to,
		storeIds,
		productTypeId,
	};

	// The month subtotals cover the whole filtered set, independent of the page
	// below — a header must read right even before "Load more" has pulled that
	// month's later receipts in, and the two together give the page total for
	// free instead of a third query.
	const [page, monthSubtotals, productTypeMatch] = await Promise.all([
		listReceiptsForUser(user.id, { ...filter, cursor }),
		getReceiptMonthSubtotalsForUser(user.id, filter),
		productTypeId
			? getProductTypeMatchTotals(user.id, { ...filter, productTypeId })
			: null,
	]);

	const totalCents = monthSubtotals.reduce((sum, m) => sum + m.totalCents, 0);
	const receiptCount =
		productTypeMatch?.receiptCount ??
		monthSubtotals.reduce((sum, m) => sum + m.receiptCount, 0);

	return {
		ready: true as const,
		rows: page.rows.map(toReceiptRow),
		nextCursor: page.nextCursor,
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
		lineCount: productTypeMatch?.lineCount ?? 0,
	};
}

type ReadyData = Extract<Route.ComponentProps["loaderData"], { ready: true }>;

/** "September 2026" from a `YYYY-MM` key, read in UTC so no viewer's timezone can roll it onto a neighbouring month. */
function monthLabelFromKey(monthKey: string): string {
	const [year, month] = monthKey.split("-").map(Number);
	return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("de-DE", {
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});
}

/** A removable filter, arrived at from a dashboard link — "Store: Continente ×". */
function FilterChip({
	label,
	onRemove,
}: {
	label: string;
	onRemove: () => void;
}) {
	return (
		<span className="inline-flex items-center gap-1 rounded-field bg-track py-1 pr-1 pl-2 text-base-content/80 text-sm">
			{label}
			<button
				type="button"
				onClick={onRemove}
				aria-label={`Remove filter: ${label}`}
				className="focus-ring rounded-field p-0.5 hover:bg-base-content/10"
			>
				<XIcon aria-hidden="true" className="h-3 w-3" />
			</button>
		</span>
	);
}

/** The printed lines a `?productType=` filter matched on this receipt — what a
 *  misread looks like, under the row it happened on. */
function MatchedLines({ lines }: { lines: ReceiptListMatchedLine[] }) {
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
						×{line.quantity} · {formatCurrency(line.totalPriceCents)}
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
				className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-base-200/40"
			>
				<FileThumb size="md" thumbnailUrl={row.thumbnailUrl} />
				<div className="min-w-0 flex-1">
					<p className="truncate font-medium">{row.storeName}</p>
					<p className="text-base-content/70 text-sm">
						{/* Read as printed, not in the viewer's timezone — the app-wide
						 * convention for a stored transaction date. */}
						{formatDate(new Date(row.transactionDateIso), undefined, {
							weekday: "short",
							day: "numeric",
							month: "short",
							timeZone: "UTC",
						})}{" "}
						· {describeCount(row.itemCount, "item")}
					</p>
					{row.matchedLines && row.matchedLines.length > 0 && (
						<MatchedLines lines={row.matchedLines} />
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
	const [searchParams, setSearchParams] = useSearchParams();
	const {
		rangeParam,
		rangeButtonLabel,
		customFrom,
		customTo,
		chain,
		storeQuery,
		monthSubtotals,
		totalCents,
		receiptCount,
		productTypeId,
		productTypeName,
		lineCount,
	} = data;

	const filterKey = `${rangeParam}-${customFrom}-${customTo}-${chain}-${storeQuery}-${productTypeId}`;
	const [rows, setRows] = useState(data.rows);
	const [nextCursor, setNextCursor] = useState(data.nextCursor);
	const [storeInput, setStoreInput] = useState(storeQuery);
	const fetcher = useFetcher<Route.ComponentProps["loaderData"]>();

	// Set once from the URL a delete redirected back with, then stripped so a
	// refresh of this page doesn't re-show it — the toast is a one-shot receipt
	// of that navigation, not page state.
	const [showDeletedToast, setShowDeletedToast] = useState(
		() => searchParams.get("deleted") === "1",
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once on mount to consume the redirect's own query param
	useEffect(() => {
		if (searchParams.get("deleted") !== "1") return;
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.delete("deleted");
				return next;
			},
			{ replace: true },
		);
	}, []);

	// A real filter change (range, custom dates or store) reloads the route and
	// replaces the list from page one; a "Load more" fetch does not touch these,
	// since it goes through `fetcher` instead.
	// biome-ignore lint/correctness/useExhaustiveDependencies: keyed on filterKey, not data identity — see above
	useEffect(() => {
		setRows(data.rows);
		setNextCursor(data.nextCursor);
		// Resyncs the search box too — not just on typing, but on a browser
		// back/forward that lands on a different `?store=` than what's in the box.
		setStoreInput(storeQuery);
	}, [filterKey]);

	useEffect(() => {
		// `ready` can only be false here if every receipt vanished between this
		// page's load and the "Load more" click — nothing to append in that case.
		if (fetcher.state === "idle" && fetcher.data?.ready) {
			const loaded = fetcher.data;
			setRows((prev) => [...prev, ...loaded.rows]);
			setNextCursor(loaded.nextCursor);
		}
	}, [fetcher.data, fetcher.state]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: only re-runs the debounce timer when the typed value changes
	useEffect(() => {
		if (storeInput === storeQuery) return;
		const id = setTimeout(() => {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					if (storeInput) next.set("store", storeInput);
					else next.delete("store");
					next.delete("cursor");
					return next;
				},
				{ replace: true },
			);
		}, 300);
		return () => clearTimeout(id);
	}, [storeInput]);

	function setRange(range: string) {
		const next = new URLSearchParams(searchParams);
		next.set("range", range);
		next.delete("from");
		next.delete("to");
		next.delete("cursor");
		setSearchParams(next, { replace: true });
	}

	function applyCustomRange(from: string, to: string) {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.set("range", "custom");
				next.set("from", from);
				next.set("to", to);
				next.delete("cursor");
				return next;
			},
			{ replace: true },
		);
	}

	function loadMore() {
		if (!nextCursor) return;
		const next = new URLSearchParams(searchParams);
		next.set("cursor", nextCursor);
		fetcher.load(`/receipts?${next.toString()}`);
	}

	/** Drops one filter a dashboard link set — the chip's `×`. */
	function removeFilter(param: string) {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.delete(param);
				next.delete("cursor");
				return next;
			},
			{ replace: true },
		);
	}

	const subtotalByMonth = new Map<string, ReceiptMonthSubtotal>(
		monthSubtotals.map((m) => [m.monthKey, m]),
	);
	const groups = groupRowsByMonth(rows);

	return (
		<div className="mx-auto max-w-3xl">
			{showDeletedToast && (
				<Toast tone="success" onDismiss={() => setShowDeletedToast(false)}>
					Receipt deleted
				</Toast>
			)}

			{(chain || productTypeName) && (
				<div className="mb-3 flex flex-wrap items-center gap-2">
					<Link
						to="/dashboard"
						className="focus-ring text-base-content/70 text-sm hover:underline"
					>
						← Back to dashboard
					</Link>
					{chain && (
						<FilterChip
							label={`Store: ${chain}`}
							onRemove={() => removeFilter("chain")}
						/>
					)}
					{productTypeName && (
						<FilterChip
							label={`Product type: ${productTypeName}`}
							onRemove={() => removeFilter("productType")}
						/>
					)}
				</div>
			)}

			<header className="mb-4">
				<h1 className="font-semibold text-2xl tracking-tight">Receipts</h1>
				<p className="text-base-content/70 text-sm">
					{productTypeName ? (
						<>
							{describeCount(lineCount, "line")} on{" "}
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
				<label className="input input-bordered flex flex-1 items-center gap-2">
					<MagnifyingGlassIcon
						className="h-4 w-4 text-base-content/50"
						aria-hidden="true"
					/>
					<input
						type="search"
						className="grow"
						placeholder="Search by store…"
						value={storeInput}
						onChange={(e) => setStoreInput(e.target.value)}
					/>
				</label>
				<DateRangePicker
					activeId={rangeParam}
					buttonLabel={rangeButtonLabel}
					customFrom={customFrom}
					customTo={customTo}
					onApplyPreset={setRange}
					onApplyCustom={applyCustomRange}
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
					{nextCursor && (
						<div className="border-hairline border-t px-5 py-4">
							<button
								type="button"
								className="btn btn-block btn-ghost btn-sm"
								onClick={loadMore}
								disabled={fetcher.state !== "idle"}
							>
								{fetcher.state !== "idle" ? "Loading…" : "Load more"}
							</button>
						</div>
					)}
				</div>
			) : (
				<p className="rounded-box border border-hairline px-5 py-10 text-center text-base-content/70">
					No receipts match this search.
				</p>
			)}
		</div>
	);
}

export default function Receipts({ loaderData }: Route.ComponentProps) {
	if (!loaderData.ready) {
		return <DashboardEmptyState />;
	}
	return <ReceiptsReady data={loaderData} />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load your receipts"
			description="Your receipts are safe — only this page failed to load. Try again in a moment."
			to="/receipts"
			label="Reload receipts"
		/>
	);
}
