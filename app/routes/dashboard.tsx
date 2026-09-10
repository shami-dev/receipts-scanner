import type React from "react";
import { type ComponentProps, useEffect, useState } from "react";
import {
	useFetcher,
	useLocation,
	useNavigation,
	useSearchParams,
} from "react-router";
import { BarList, type BarListRow } from "~/components/dashboard/bar-list";
import { CategoryDonut } from "~/components/dashboard/category-donut";
import { ColumnChart } from "~/components/dashboard/column-chart";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { PanelCard } from "~/components/dashboard/panel-card";
import {
	type SubcategoryExpansion,
	SubcategoryList,
} from "~/components/dashboard/subcategory-list";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import { buildCategoryBreakdown } from "~/lib/category-breakdown";
import { getAllTimeRange, RANGE_IDS, resolveDateRange } from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";
import { buildMonthlyTrend, type MonthlyTrend } from "~/lib/monthly-trend";
import {
	getFirstReceiptDateForUser,
	getMonthlySpendForUserInRange,
	getSpendingByStoreForUserInRange,
	getSpendingsByCategoryForUserInRange,
	getSpendingsBySubcategoryForUserInRange,
	getTotalsForUserInRange,
} from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";
import {
	buildChainBreakdown,
	type ChainBarRow,
	chainBreakdownToBarRows,
	describeChainCount,
	type StoreSpendInput,
} from "~/lib/store-chain";
import {
	buildSubcategoryBreakdown,
	type SubcategoryBreakdown,
} from "~/lib/subcategory-breakdown";
import {
	type SubcategoryItemsResponse,
	subcategoryItemsUrl,
} from "~/lib/subcategory-items";

import type { Route } from "./+types/dashboard";

interface SpendByChain {
	rows: ChainBarRow[];
	countText: string;
	hasData: boolean;
}

/**
 * "Spend by chain" — the period's store rows folded onto chains
 * (`app/lib/store-chain.ts`) and rendered through the shared `BarList`.
 * `buildChainBreakdown` drops no cents, so the rows sum back to the period's
 * confirmed spend. Widths are max-relative — a ranking, with the tail
 * collapsed, not a claim about the whole.
 */
function loadSpendByChain(storeRows: StoreSpendInput[]): SpendByChain {
	const breakdown = buildChainBreakdown(storeRows);
	return {
		rows: chainBreakdownToBarRows(breakdown, formatCurrency),
		countText: describeChainCount(breakdown.rows),
		hasData: breakdown.rows.length > 0,
	};
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const rawRange = url.searchParams.get("range") ?? "current-month";
	// A hand-edited `?range=` must not leak into `activeId` / `periodKey`.
	const rangeParam = RANGE_IDS.has(rawRange) ? rawRange : "current-month";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";

	const now = new Date();

	// The whole page is drawn from confirmed receipts; with none on record there
	// is nothing to chart and every query below would just return zeros, so the
	// route short-circuits to the empty state (see the audit doc §2.6).
	const firstReceiptDate = await getFirstReceiptDateForUser(user.id);
	if (firstReceiptDate === null) {
		return { ready: false as const };
	}

	const {
		from,
		to,
		label: rangeLabel,
	} = rangeParam === "all-time"
		? getAllTimeRange(firstReceiptDate, now)
		: resolveDateRange(rangeParam, fromParam, toParam, now);

	// No query depends on another, so they all run concurrently.
	const [monthlySpendRows, storeRows, categoryRows, subcategoryRows, totals] =
		await Promise.all([
			getMonthlySpendForUserInRange(user.id, from, to),
			getSpendingByStoreForUserInRange(user.id, from, to),
			getSpendingsByCategoryForUserInRange(user.id, from, to),
			getSpendingsBySubcategoryForUserInRange(user.id, from, to),
			getTotalsForUserInRange(user.id, from, to),
		]);

	const monthlyTrend = buildMonthlyTrend(
		monthlySpendRows,
		from,
		to,
		rangeParam === "all-time",
		now,
	);
	const spendByChain = loadSpendByChain(storeRows);
	const byCategory = buildCategoryBreakdown(
		categoryRows,
		totals.totalSpentCents,
	);
	// The donut's own denominator, so a share reads the same in both panels.
	const bySubcategory = buildSubcategoryBreakdown(
		subcategoryRows,
		byCategory.totalCents,
	);

	return {
		ready: true as const,
		monthlyTrend,
		spendByChain,
		byCategory,
		bySubcategory,
		// The resolved window, for the expansion endpoint — see
		// `subcategoryItemsUrl`.
		fromIso: from.toISOString(),
		toIso: to.toISOString(),
		receiptCount: totals.receiptCount,
		itemCount: totals.itemCount,
		rangeLabel,
		rangeParam,
		// The all-time label ("First receipt … — N months") is too long for a
		// button face; every other range's label is already button-sized.
		rangeButtonLabel: rangeParam === "all-time" ? "All time" : rangeLabel,
		customFrom: rangeParam === "custom" ? fromParam : "",
		customTo: rangeParam === "custom" ? toParam : "",
	};
}

/** How many chains the list shows before asking. */
const CHAIN_CAP = 5;

/**
 * The one-line basis under the donut's title — what the ring was computed from.
 * This is all that survives of the three stat tiles: "Total spent" is the
 * donut's own centre, and the counts are context for it rather than figures in
 * their own right.
 */
function describeBasis(receiptCount: number, itemCount: number): string {
	const receipts = `${receiptCount} ${receiptCount === 1 ? "receipt" : "receipts"}`;
	const items = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
	return `${receipts} · ${items}`;
}

/**
 * A `BarList` that shows `cap` rows and keeps the rest behind a toggle.
 *
 * The expanded flag is deliberately component state rather than a search param:
 * every `setSearchParams` on this route re-runs the whole loader, so routing a
 * disclosure toggle through the URL would pay a full round trip to reveal rows
 * the client already has.
 *
 * State is per-instance, so a caller whose rows change identity should pass a
 * `key` to remount it, or an expanded list will carry over into the next set.
 */
function CappedBarList({
	rows,
	cap,
	noun,
	scale,
	onSelect,
}: {
	rows: BarListRow[];
	cap: number;
	/** Plural, for the toggle: "Show all 8 chains". */
	noun: string;
	scale?: ComponentProps<typeof BarList>["scale"];
	onSelect?: (id: string) => void;
}) {
	const [expanded, setExpanded] = useState(false);
	const hidden = rows.length - cap;

	return (
		<div className="flex flex-col gap-3">
			<BarList
				rows={expanded ? rows : rows.slice(0, cap)}
				scale={scale}
				onSelect={onSelect}
			/>
			{hidden > 0 && (
				<button
					type="button"
					className="btn btn-ghost btn-xs self-start"
					aria-expanded={expanded}
					onClick={() => setExpanded((v) => !v)}
				>
					{expanded ? "Show fewer" : `Show all ${rows.length} ${noun}`}
				</button>
			)}
		</div>
	);
}

/** How many subcategories the list shows before asking. */
const SUBCATEGORY_CAP = 7;

/**
 * "By subcategory" — the ranked list, its category filter, and the fetch
 * behind an expanded row.
 *
 * The filter is client-side over rows the loader already sent: scoping the
 * list is a reading of data that is on the page, not a different question, and
 * routing it through the URL would re-run all five aggregates to hide rows the
 * browser is already holding. Shares stay taken against the whole period
 * either way — filtering changes what you are looking at, not what it is a
 * share of — so a scoped list still reads against the donut beside it.
 *
 * One row is open at a time, so one fetcher is enough — but its `data` outlives
 * the row it was loaded for, so the response's echoed `subcategoryId` is what
 * decides whether what it holds belongs to the row that is open. `fetcher.state`
 * alone would not: a click sets `openId` in the same render that still sees the
 * previous row's settled data.
 *
 * The caller keys this on the period: `openId`, the fetched items and the
 * list's own "show all" flag all describe a set of rows that a period switch
 * replaces wholesale.
 */
function SubcategoryPanel({
	breakdown,
	fromIso,
	toIso,
	className,
}: {
	breakdown: SubcategoryBreakdown;
	fromIso: string;
	toIso: string;
	className?: string;
}) {
	const [categoryId, setCategoryId] = useState("");
	const [openId, setOpenId] = useState<string | null>(null);
	const fetcher = useFetcher<SubcategoryItemsResponse | { error: string }>();

	const rows =
		categoryId === ""
			? breakdown.rows
			: breakdown.rows.filter((row) => row.categoryId === categoryId);

	function toggle(id: string) {
		if (openId === id) {
			setOpenId(null);
			return;
		}
		setOpenId(id);
		fetcher.load(subcategoryItemsUrl(id, fromIso, toIso));
	}

	let expansion: SubcategoryExpansion | null = null;
	if (openId !== null) {
		const loaded = fetcher.data;
		if (loaded !== undefined && "items" in loaded) {
			expansion =
				loaded.subcategoryId === openId
					? { id: openId, status: "ready", items: loaded.items }
					: { id: openId, status: "loading", items: [] };
		} else {
			// An error response carries no id to match on, but the only way to
			// provoke one is a request this component does not make.
			expansion = {
				id: openId,
				status: loaded === undefined ? "loading" : "error",
				items: [],
			};
		}
	}

	return (
		<PanelCard
			className={className}
			title="By subcategory"
			meta={
				breakdown.categories.length > 1 && (
					<label className="flex items-center gap-2 text-base-content/70 text-xs">
						Filtered by
						<select
							className="select select-bordered select-sm w-auto"
							value={categoryId}
							onChange={(e) => {
								setCategoryId(e.target.value);
								// The open row may not survive the new scope.
								setOpenId(null);
							}}
						>
							<option value="">All categories</option>
							{breakdown.categories.map((category) => (
								<option key={category.id} value={category.id}>
									{category.label}
								</option>
							))}
						</select>
					</label>
				)
			}
		>
			{rows.length > 0 ? (
				<div className="py-1">
					<SubcategoryList
						rows={rows}
						cap={SUBCATEGORY_CAP}
						expansion={expansion}
						onToggle={toggle}
					/>
				</div>
			) : (
				<p className="px-5 py-4 text-base text-base-content/70">
					{breakdown.hasData
						? "Nothing in this category in this period."
						: "No categorised lines in this period to rank."}
				</p>
			)}
		</PanelCard>
	);
}

function MonthlyTrendPanel({
	trend,
	className,
}: {
	trend: MonthlyTrend;
	className?: string;
}) {
	const [showTable, setShowTable] = useState(false);

	return (
		<PanelCard
			className={className}
			title="Monthly spend"
			meta={
				trend.show && (
					<div className="flex items-center gap-3">
						<span className="font-mono text-xs text-base-content/70">
							{trend.rangeText}
						</span>
						<button
							type="button"
							className="btn btn-ghost btn-xs"
							onClick={() => setShowTable((v) => !v)}
						>
							{showTable ? "View as chart" : "View as table"}
						</button>
					</div>
				)
			}
			footer={
				trend.show && (
					<p className="text-xs text-base-content/70">
						Grouped by the purchase date printed on the receipt. {trend.footer}
					</p>
				)
			}
		>
			{!trend.show ? (
				<p className="px-5 py-6 text-base text-base-content/70">
					No spend in this period to chart.
				</p>
			) : showTable ? (
				<div className="px-5 py-4">
					<table className="w-full text-sm">
						<thead>
							<tr className="border-base-300 border-b">
								<th className="py-1.5 text-left font-medium text-base-content/70">
									Month
								</th>
								<th className="py-1.5 text-right font-medium text-base-content/70">
									Spend
								</th>
								<th className="py-1.5 text-right font-medium text-base-content/70">
									Receipts
								</th>
							</tr>
						</thead>
						<tbody>
							{trend.tableRows.map((row) => (
								<tr key={row.key} className="border-base-300/50 border-b">
									<td className="py-1.5">
										{row.label}
										<span className="text-base-content/70">{row.note}</span>
									</td>
									<td className="py-1.5 text-right font-mono tabular-nums">
										{row.amount}
									</td>
									<td className="py-1.5 text-right font-mono text-base-content/70 tabular-nums">
										{row.receiptCount}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : (
				<div className="px-5 py-5">
					<ColumnChart columns={trend.columns} />
				</div>
			)}
		</PanelCard>
	);
}

type ReadyData = Extract<Route.ComponentProps["loaderData"], { ready: true }>;

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const [searchParams, setSearchParams] = useSearchParams();
	// `?discarded=1` is set once, by the redirect a review's own discard action
	// sends here (`upload.review.tsx`'s `nextReview`). Captured into state on
	// the first render rather than read from `searchParams` on every one: the
	// effect below strips the param right back off the URL, and left in place
	// it would reappear on a plain refresh and get cloned into every other
	// query-string navigation this page does (`setRange`, ...), pinning a stale
	// confirmation to the dashboard indefinitely.
	const [showDiscardedBanner] = useState(
		() => searchParams.get("discarded") === "1",
	);
	// Runs once, off the URL this route mounted with — not on every
	// `searchParams`/`setSearchParams` identity change a later range switch
	// produces.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("discarded")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("discarded");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	// Shown ahead of both branches below: discarding your only-ever review
	// lands on the empty state, not the chart.
	const discardedBanner = showDiscardedBanner && (
		<Panel tone="neutral" className="mx-auto max-w-7xl px-5 py-4">
			<p className="text-sm">
				Receipt discarded. The photo and the extracted items are gone.
			</p>
		</Panel>
	);

	if (!loaderData.ready) {
		return (
			<>
				{discardedBanner}
				<DashboardEmptyState />
			</>
		);
	}
	return <DashboardReady data={loaderData} banner={discardedBanner} />;
}

function DashboardReady({
	data,
	banner,
}: {
	data: ReadyData;
	banner: React.ReactNode;
}) {
	const {
		rangeButtonLabel,
		rangeParam,
		customFrom,
		customTo,
		monthlyTrend,
		spendByChain,
		byCategory,
		bySubcategory,
		fromIso,
		toIso,
		receiptCount,
		itemCount,
	} = data;
	const [searchParams, setSearchParams] = useSearchParams();
	const navigation = useNavigation();
	const location = useLocation();
	// A period switch is a same-route reload: hold the current render at reduced
	// opacity while the next loader runs rather than flashing a skeleton (audit
	// doc §2.6). Same-path check so navigating away doesn't dim.
	const isReloading =
		navigation.state === "loading" &&
		navigation.location?.pathname === location.pathname;

	// Changing the period swaps every list's rows without remounting the tree, so
	// an expanded list would stay expanded over unrelated data — and could keep a
	// "Show fewer" state for a period with fewer rows than the cap. Keying the
	// capped lists on the period collapses them with it.
	const periodKey = `${rangeParam}-${customFrom}-${customTo}`;

	function setRange(range: string) {
		const next = new URLSearchParams(searchParams);
		next.set("range", range);
		next.delete("from");
		next.delete("to");
		setSearchParams(next, { replace: true });
	}

	function applyCustomRange(from: string, to: string) {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.set("range", "custom");
				next.set("from", from);
				next.set("to", to);
				return next;
			},
			{ replace: true },
		);
	}

	return (
		<>
			{/* Pinned directly below the (also sticky) app nav. Breaks out of the
			 * layout's `p-4` with `-mx-4 -mt-4` so the border spans the viewport
			 * like the nav's; the inner block stays aligned with `<main>`. */}
			<header className="-mx-4 -mt-4 sticky top-(--app-nav-h) z-30 mb-4 border-base-300 border-b bg-base-100 px-4">
				<div className="mx-auto flex max-w-7xl items-center justify-between gap-4 py-3">
					<h1 className="font-semibold text-2xl tracking-tight">Spending</h1>
					<DateRangePicker
						activeId={rangeParam}
						buttonLabel={rangeButtonLabel}
						customFrom={customFrom}
						customTo={customTo}
						onApplyPreset={setRange}
						onApplyCustom={applyCustomRange}
					/>
				</div>
			</header>
			<main
				aria-busy={isReloading}
				className={`mx-auto flex max-w-7xl flex-col gap-5 transition-opacity${
					isReloading ? " opacity-60" : ""
				}`}
			>
				{banner}

				{/* Still missing the store table and the fixed-frame monthly chart;
				 * they land in their own changes. `items-start` keeps every panel its
				 * own height. */}
				<div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
					{/* The donut is the page's opening statement — it is the old "Total
					 * spent" tile decomposed, which is why the three stat numbers it
					 * replaced are down to a one-line meta here. */}
					<PanelCard
						className="lg:col-span-7"
						emphasis="lead"
						title="By category"
						meta={
							<span className="font-mono text-xs text-base-content/70">
								{describeBasis(receiptCount, itemCount)}
							</span>
						}
						footer={
							<p className="max-w-3xl text-xs text-base-content/70">
								Every category with spend in this period, plus what the receipt
								totals cover but no categorised line does — unscanned lines,
								discounts taken off the total, and rounding. The ring adds up to
								the figure in its middle.
							</p>
						}
					>
						{byCategory.hasData ? (
							<div className="px-5 py-5">
								<CategoryDonut
									slices={byCategory.slices}
									totalCents={byCategory.totalCents}
								/>
							</div>
						) : (
							<p className="px-5 py-4 text-base text-base-content/70">
								No spend in this period to break down.
							</p>
						)}
					</PanelCard>

					<PanelCard
						className="lg:col-span-5"
						emphasis="quiet"
						title="Spend by chain"
						meta={
							<span className="text-xs text-base-content/70">
								{spendByChain.countText}
							</span>
						}
						footer={
							<p className="max-w-3xl text-xs text-base-content/70">
								Chains come from the store name you confirmed at review, so
								branches of one chain fold together. Independent shops and
								market stalls are grouped and muted — they're one row by
								necessity, not by size.
							</p>
						}
					>
						{spendByChain.hasData ? (
							<div className="px-4 py-3">
								<CappedBarList
									key={periodKey}
									rows={spendByChain.rows}
									cap={CHAIN_CAP}
									noun="chains"
								/>
							</div>
						) : (
							<p className="px-4 py-3 text-base text-base-content/70">
								No receipts in this period to group.
							</p>
						)}
					</PanelCard>

					{/* Full width: sixty rows that each open into a product list need
					 * the whole measure, and it is the page's one drill-down. */}
					<SubcategoryPanel
						key={periodKey}
						className="lg:col-span-12"
						breakdown={bySubcategory}
						fromIso={fromIso}
						toIso={toIso}
					/>

					{/* Full width at the foot: twelve months of columns need the room, and
					 * it is the one panel read left-to-right rather than as a ranked list. */}
					<MonthlyTrendPanel trend={monthlyTrend} className="lg:col-span-12" />
				</div>
			</main>
		</>
	);
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	return (
		<RouteErrorBoundary
			error={error}
			title="Could not load your spending"
			description="Your receipts are safe — only this page failed to load. Try again in a moment."
			to="/dashboard"
			label="Reload dashboard"
		/>
	);
}
