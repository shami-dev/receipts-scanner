import { useEffect, useState } from "react";
import {
	data,
	useLocation,
	useNavigation,
	useSearchParams,
} from "react-router";
import { CategoryBars } from "~/components/dashboard/category-bars";
import { CategoryFilterMenu } from "~/components/dashboard/category-filter-menu";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { buildRangeButtonLabel } from "~/components/dashboard/date-range/presets";
import { MonthlySpendingPanel } from "~/components/dashboard/monthly-spending-panel";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import { SpendingHeader } from "~/components/dashboard/spending-header";
import { StoreList } from "~/components/dashboard/store-list";
import { SubcategoryList } from "~/components/dashboard/subcategory-list";
import { StreamedPriceHistoryPanel } from "~/components/prices/price-history-panel";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Toast, type ToastTone } from "~/components/ui/toast";
import {
	buildCategoryBreakdown,
	type CategoryBreakdown,
} from "~/lib/category-breakdown";
import {
	dashboardRangeCookie,
	parseDashboardRange,
} from "~/lib/cookies.server";
import { getAllTimeRange, RANGE_IDS, resolveDateRange } from "~/lib/date-range";
import { formatDateRangeCompact } from "~/lib/format";
import {
	buildPeriodComparison,
	resolveComparisonPlan,
} from "~/lib/period-comparison";
import {
	buildPriceHistory,
	rankPriceHistoryBySpend,
} from "~/lib/price-history";
import { buildPricePanel, type PricePanel } from "~/lib/price-history-cards";
import {
	getFirstReceiptDateForUser,
	getMonthlySpendForUserInRange,
	getPriceHistoryPurchasesForUser,
	getSpendingByStoreForUserInRange,
	getSpendingsByCategoryForUserInRange,
	getSpendingsByProductForUserInSubcategories,
	getSpendingsBySubcategoryForUserInRange,
	getTotalsForUserInRange,
} from "~/lib/receipts.server";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { requireUser } from "~/lib/require-user.server";
import {
	buildChainBreakdown,
	buildStoreTableRows,
	type StoreSpendInput,
	type StoreTableRow,
} from "~/lib/store-chain";
import {
	buildSubcategoryBreakdown,
	type SubcategoryBreakdown,
} from "~/lib/subcategory-breakdown";
import {
	rankSubcategoryItems,
	type SubcategoryItem,
} from "~/lib/subcategory-items";

import type { Route } from "./+types/dashboard";

interface ByStore {
	rows: StoreTableRow[];
	hasData: boolean;
}

/** How many subcategories the list shows before asking — and how many of the
 *  top rows the loader preloads products for, see `loader` below. */
const SUBCATEGORY_CAP = 7;

/**
 * "By store" — the period's store rows folded onto chains
 * (`app/lib/store-chain.ts`) and ranked by spend. `buildChainBreakdown` drops
 * no cents, so the rows sum back to the period's confirmed spend and a share
 * here means what a share means in By category.
 */
function loadByStore(storeRows: StoreSpendInput[]): ByStore {
	const breakdown = buildChainBreakdown(storeRows);
	return {
		rows: buildStoreTableRows(breakdown),
		hasData: breakdown.rows.length > 0,
	};
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	// An explicit `?range=` wins; without one, fall back to the period the user
	// last picked, then to the current month.
	const saved = url.searchParams.has("range")
		? null
		: await parseDashboardRange(request);
	const rawRange =
		url.searchParams.get("range") ?? saved?.range ?? "current-month";
	// A hand-edited `?range=` must not leak into `activeId` / `periodKey`.
	const rangeParam = RANGE_IDS.has(rawRange) ? rawRange : "current-month";
	const fromParam = url.searchParams.get("from") ?? saved?.from ?? "";
	const toParam = url.searchParams.get("to") ?? saved?.to ?? "";

	const now = new Date();

	// The whole page is drawn from confirmed receipts; with none on record there
	// is nothing to chart and every query below would just return zeros, so the
	// route short-circuits to the empty state (see the audit doc §2.6).
	const firstReceiptDate = await getFirstReceiptDateForUser(user.id);
	if (firstReceiptDate === null) {
		return { ready: false as const };
	}

	// "Price history" doesn't depend on the period, and the page must not wait
	// for it: started before the period's queries, handed to the page as a
	// promise, and streamed in behind a skeleton. A failure only hides the panel.
	const pricePanel: Promise<PricePanel | null> =
		getPriceHistoryPurchasesForUser(user.id)
			.then(({ purchases }) =>
				buildPricePanel(rankPriceHistoryBySpend(buildPriceHistory(purchases))),
			)
			.catch((error) => {
				console.error("price history panel failed", error);
				return null;
			});

	const {
		from,
		to,
		label: rangeLabel,
	} = rangeParam === "all-time"
		? getAllTimeRange(firstReceiptDate, now)
		: resolveDateRange(rangeParam, fromParam, toParam, now);

	// "Monthly spending" sets the period against its equivalent span (see
	// `resolveComparisonPlan`), so it queries that span's totals too — and the
	// period's months, for presets long enough to quote a monthly average.
	const comparisonPlan = resolveComparisonPlan(
		rangeParam,
		{ from, to },
		now,
		firstReceiptDate,
	);

	// No query depends on another, so they all run concurrently.
	const [
		monthlySpendRows,
		storeRows,
		categoryRows,
		subcategoryRows,
		totals,
		comparisonTotals,
	] = await Promise.all([
		comparisonPlan.monthlyAverage
			? getMonthlySpendForUserInRange(user.id, from, to)
			: [],
		getSpendingByStoreForUserInRange(user.id, from, to),
		getSpendingsByCategoryForUserInRange(user.id, from, to),
		getSpendingsBySubcategoryForUserInRange(user.id, from, to),
		getTotalsForUserInRange(user.id, from, to),
		comparisonPlan.comparison
			? getTotalsForUserInRange(
					user.id,
					comparisonPlan.comparison.from,
					comparisonPlan.comparison.to,
				)
			: null,
	]);

	const byStore = loadByStore(storeRows);
	const byCategory = buildCategoryBreakdown(
		categoryRows,
		totals.totalSpentCents,
	);
	const topCategory = byCategory.bars.find((bar) => !bar.hatched);
	const periodComparison = buildPeriodComparison({
		plan: comparisonPlan,
		selectedTotals: totals,
		comparisonTotals,
		monthlyRows: monthlySpendRows,
		topSpend: topCategory
			? { label: topCategory.label, cents: topCategory.cents }
			: null,
		firstReceiptDate,
		now,
	});
	// By category's own denominator, so a share reads the same in both panels.
	const bySubcategory = buildSubcategoryBreakdown(
		subcategoryRows,
		byCategory.totalCents,
	);

	// The panel shows these `SUBCATEGORY_CAP` rows before "Show all", so their
	// products are worth shipping with the page rather than making every visit
	// wait on a client round trip, after hydration, for something already known
	// to be on screen. Sequential after `bySubcategory`: which rows are "the
	// top ones" is exactly what that just computed. A row beyond the cap, or
	// one only visible because a category filter surfaced it from outside this
	// unfiltered top set, still fetches for itself — see `SubcategoryListRow`.
	//
	// One grouped query, not one per row: `db` is a remote connection, so seven
	// queries would be seven network round trips. And guarded on its own — a
	// failed preload should not take the whole dashboard down with it, so every
	// row just falls back to fetching itself when its id isn't a key below.
	const preloadIds = bySubcategory.rows
		.slice(0, SUBCATEGORY_CAP)
		.map((row) => row.id);
	const subcategoryPreload: Record<string, SubcategoryItem[]> = {};
	try {
		const preloadedProducts = await getSpendingsByProductForUserInSubcategories(
			user.id,
			from,
			to,
			{ subcategoryIds: preloadIds },
		);
		const byId = new Map<string, SubcategoryItem[]>(
			preloadIds.map((id) => [id, []]),
		);
		for (const row of preloadedProducts) {
			byId.get(row.subcategoryId)?.push(row);
		}
		for (const [id, items] of byId) {
			subcategoryPreload[id] = rankSubcategoryItems(items);
		}
	} catch (error) {
		console.error("subcategory items preload failed", error);
	}

	const payload = {
		ready: true as const,
		periodComparison,
		byStore,
		byCategory,
		bySubcategory,
		subcategoryPreload,
		pricePanel,
		// The resolved window — every row outside the preload above fetches
		// itself from `resources/subcategory-items` with these bounds, see
		// `subcategoryItemsUrl`.
		fromIso: from.toISOString(),
		toIso: to.toISOString(),
		// Formatted here, not in the component: `from`/`to` are calendar days
		// in the server's timezone, and the browser re-reading them from the ISO
		// strings above would land on its own — a different day wherever the two
		// differ, and a hydration mismatch.
		caption: describeBasis(from, to, totals.receiptCount, totals.itemCount),
		rangeLabel,
		rangeParam,
		rangeButtonLabel: buildRangeButtonLabel(rangeParam, rangeLabel),
		customFrom: rangeParam === "custom" ? fromParam : "",
		customTo: rangeParam === "custom" ? toParam : "",
	};
	return data(payload, {
		headers: {
			"Set-Cookie": await dashboardRangeCookie.serialize({
				range: rangeParam,
				from: payload.customFrom,
				to: payload.customTo,
			}),
		},
	});
}

/** Forward the loader's `Set-Cookie` on the document response too. */
export function headers({ loaderHeaders }: Route.HeadersArgs) {
	return loaderHeaders;
}

/**
 * The caption beside the header's total — what that figure was computed from.
 * This is all that survives of the three stat tiles: "Total spent" is the
 * header figure, and the counts are context for it rather than figures in
 * their own right.
 */
function describeBasis(
	from: Date,
	to: Date,
	receiptCount: number,
	itemCount: number,
): string {
	const receipts = `${receiptCount} ${receiptCount === 1 ? "receipt" : "receipts"}`;
	const items = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
	return `${formatDateRangeCompact(from, to)} · ${receipts} · ${items}`;
}

/**
 * The header's title — "September spending" for the single-month presets,
 * where the period reads naturally as a name; every other preset (rolling
 * windows, year to date, all time, custom) falls back to the plain "Spending"
 * rather than forcing its label into the same shape.
 */
function describeSpendingTitle(rangeParam: string, rangeLabel: string): string {
	if (rangeParam === "current-month" || rangeParam === "last-month") {
		return `${rangeLabel.split(" ")[0]} spending`;
	}
	return "Spending";
}

/**
 * "By subcategory" — the ranked list and its category filter. Each row fetches
 * and opens independently now (`SubcategoryList` owns that), so this only
 * reads the filter's scope; `CategoryPanels` owns the state, since "By
 * category"'s bars are the other way into the same filter.
 *
 * The filter is client-side over rows the loader already sent: scoping the
 * list is a reading of data that is on the page, not a different question, and
 * routing it through the URL would re-run all five aggregates to hide rows the
 * browser is already holding. Shares stay taken against the whole period
 * either way — filtering changes what you are looking at, not what it is a
 * share of — so a scoped list still reads against the category bars beside it.
 *
 * `preloadedItems` covers the loader's unfiltered top `SUBCATEGORY_CAP` rows —
 * a filtered view can surface a row outside that set, and that row just
 * fetches for itself like a "Show all" row does.
 */
function SubcategoryPanel({
	breakdown,
	fromIso,
	toIso,
	period,
	preloadedItems,
	categoryId,
	onCategoryChange,
}: {
	breakdown: SubcategoryBreakdown;
	fromIso: string;
	toIso: string;
	period: DashboardPeriod;
	preloadedItems: Record<string, SubcategoryItem[]>;
	/** `""` for "All categories" — shared with the "By category" bars. */
	categoryId: string;
	onCategoryChange: (id: string) => void;
}) {
	const rows =
		categoryId === ""
			? breakdown.rows
			: breakdown.rows.filter((row) => row.categoryId === categoryId);

	return (
		<PanelCard
			// Opened in full, the list is far taller than its neighbours: it
			// spans both grid rows and By month goes full width beneath, so the
			// four panels reflow into a bento rather than stretching By category
			// to match. This leans on the DOM order (By category, this, Where you
			// shopped, By month) for the auto-placement to land as intended.
			className="lg:group-has-[[data-subs-expanded=true]]/main:row-span-2"
			title="Top subcategories"
			meta={
				breakdown.categories.length > 1 && (
					<CategoryFilterMenu
						categories={breakdown.categories}
						activeId={categoryId}
						onChange={onCategoryChange}
					/>
				)
			}
		>
			{rows.length > 0 ? (
				<div>
					<SubcategoryList
						rows={rows}
						cap={SUBCATEGORY_CAP}
						period={period}
						fromIso={fromIso}
						toIso={toIso}
						preloadedItems={preloadedItems}
					/>
				</div>
			) : (
				<PanelEmpty>
					{breakdown.hasData
						? "Nothing in this category in this period."
						: "No categorised lines in this period to rank."}
				</PanelEmpty>
			)}
		</PanelCard>
	);
}

/**
 * "By category" and "By subcategory" together: clicking a category bar
 * scopes the subcategory list beside it, exactly as picking it from that
 * panel's own menu does, so the two panels share one filter rather than each
 * keeping its own. Keyed by the caller on the period, like `SubcategoryPanel`
 * used to be — a period switch remounts this and the filter resets with it.
 */
function CategoryPanels({
	byCategory,
	bySubcategory,
	fromIso,
	toIso,
	period,
	preloadedItems,
}: {
	byCategory: CategoryBreakdown;
	bySubcategory: SubcategoryBreakdown;
	fromIso: string;
	toIso: string;
	period: DashboardPeriod;
	preloadedItems: Record<string, SubcategoryItem[]>;
}) {
	const [categoryId, setCategoryId] = useState("");

	// A bar's own click is a toggle — clicking the active category again
	// clears the filter, same as picking "All categories" from the menu.
	function toggleCategory(id: string) {
		setCategoryId((current) => (current === id ? "" : id));
	}

	return (
		<>
			<PanelCard title="By category" insetX="px-3 sm:px-4">
				{byCategory.hasData ? (
					<div>
						<CategoryBars
							bars={byCategory.bars}
							activeCategoryId={categoryId}
							onCategoryClick={toggleCategory}
						/>
					</div>
				) : (
					<PanelEmpty insetX="px-3 sm:px-4">
						No spend in this period to break down.
					</PanelEmpty>
				)}
			</PanelCard>

			<SubcategoryPanel
				breakdown={bySubcategory}
				fromIso={fromIso}
				toIso={toIso}
				period={period}
				preloadedItems={preloadedItems}
				categoryId={categoryId}
				onCategoryChange={setCategoryId}
			/>
		</>
	);
}

type ReadyData = Extract<Route.ComponentProps["loaderData"], { ready: true }>;

/**
 * How a review that has just ended reads on the page it lands on. Both come
 * from `upload.review.tsx`'s `nextReview`, which sends the last receipt of a
 * queue here with the outcome in the query string.
 */
const CONFIRMATION: Record<
	"saved" | "discarded",
	{ tone: ToastTone; message: string }
> = {
	saved: {
		tone: "success",
		message: "Receipt saved. It counts towards your spending from now on.",
	},
	// Not a win, just a thing that happened — hence the quiet tone.
	discarded: {
		tone: "neutral",
		message: "Receipt discarded. The photo and the extracted items are gone.",
	},
};

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const [searchParams, setSearchParams] = useSearchParams();
	// `?saved=1` / `?discarded=1` are set once, by the redirect a review's own
	// save or discard action sends here when it empties the To review list
	// (`to-review.receipt.tsx`'s `nextReview`).
	// Captured into state on the first render rather than read from
	// `searchParams` on every one: the effect below strips the param right back
	// off the URL, and left in place it would reappear on a plain refresh and
	// get cloned into every other query-string navigation this page does
	// (`setRange`, ...), pinning a stale confirmation to the dashboard
	// indefinitely. State, not a ref, because dismissing the toast — by hand or
	// on its own timer — has to re-render the page without it.
	const [confirmation, setConfirmation] = useState<
		keyof typeof CONFIRMATION | null
	>(() => {
		if (searchParams.get("saved") === "1") return "saved";
		if (searchParams.get("discarded") === "1") return "discarded";
		return null;
	});
	// Runs once, off the URL this route mounted with — not on every
	// `searchParams`/`setSearchParams` identity change a later range switch
	// produces.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (searchParams.has("saved") || searchParams.has("discarded")) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("saved");
					next.delete("discarded");
					return next;
				},
				{ replace: true },
			);
		}
	}, []);

	// Rendered after both branches below, and out of the flow: it is fixed to
	// the corner, so neither the chart nor the empty state — where discarding
	// your only-ever review lands — moves to make room for it.
	const toast = confirmation !== null && (
		<Toast
			tone={CONFIRMATION[confirmation].tone}
			onDismiss={() => setConfirmation(null)}
		>
			{CONFIRMATION[confirmation].message}
		</Toast>
	);

	if (!loaderData.ready) {
		return (
			<>
				<DashboardEmptyState />
				{toast}
			</>
		);
	}
	return (
		<>
			<DashboardReady data={loaderData} />
			{toast}
		</>
	);
}

function DashboardReady({ data }: { data: ReadyData }) {
	const {
		rangeButtonLabel,
		rangeLabel,
		rangeParam,
		customFrom,
		customTo,
		periodComparison,
		byStore,
		byCategory,
		bySubcategory,
		subcategoryPreload,
		fromIso,
		toIso,
		caption,
		pricePanel,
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
	// The same three fields, shaped for a panel's `/receipts` link — carried
	// through unresolved so `/receipts` re-resolves the period itself.
	const period: DashboardPeriod = { rangeParam, customFrom, customTo };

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
			<SpendingHeader
				title={describeSpendingTitle(rangeParam, rangeLabel)}
				totalCents={byCategory.totalCents}
				caption={caption}
				isReloading={isReloading}
				headline={periodComparison?.headline ?? null}
				picker={
					<DateRangePicker
						activeId={rangeParam}
						buttonLabel={rangeButtonLabel}
						customFrom={customFrom}
						customTo={customTo}
						onApplyPreset={setRange}
						onApplyCustom={applyCustomRange}
					/>
				}
			/>
			<main
				aria-busy={isReloading}
				className={`group/main mx-auto grid max-w-7xl grid-cols-1 gap-5 transition-opacity lg:grid-cols-2 ${
					isReloading ? "opacity-60" : ""
				}`}
			>
				{/* Four peer panels in the order they answer in — where the money
				 * went beside what it bought, then where it was spent beside when —
				 * a 2×2 from `lg` and that same order stacked below it. One weight
				 * for all four: none is a footnote to another.
				 *
				 * Rows keep the grid's default `items-stretch`, so two panels side
				 * by side are always one height, and an empty panel's body grows to
				 * match its neighbour. A panel with nothing to show drops its meta
				 * and renders `PanelEmpty`. */}
				{/* The page's one drill-down: sixty rows that each open into a
				 * product list, filterable from either panel. */}
				<CategoryPanels
					key={periodKey}
					byCategory={byCategory}
					bySubcategory={bySubcategory}
					fromIso={fromIso}
					toIso={toIso}
					period={period}
					preloadedItems={subcategoryPreload}
				/>

				<PanelCard title="Where you shopped">
					{byStore.hasData ? (
						<StoreList rows={byStore.rows} period={period} />
					) : (
						<PanelEmpty>No receipts in this period to group.</PanelEmpty>
					)}
				</PanelCard>

				<MonthlySpendingPanel
					comparison={periodComparison}
					className="lg:group-has-[[data-subs-expanded=true]]/main:col-span-2"
				/>

				<StreamedPriceHistoryPanel panel={pricePanel} loadKey={location.key} />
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
