import type React from "react";
import { type ComponentProps, useEffect, useState } from "react";
import { useLocation, useNavigation, useSearchParams } from "react-router";
import { BarList, type BarListRow } from "~/components/dashboard/bar-list";
import { ColumnChart } from "~/components/dashboard/column-chart";
import {
	DashboardEmptyState,
	DashboardSmallScreenNote,
} from "~/components/dashboard/dashboard-states";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { PanelCard } from "~/components/dashboard/panel-card";
import {
	StackedBar,
	StackedBarLegend,
	type StackedSegment,
} from "~/components/dashboard/stacked-bar";
import { StatTile } from "~/components/dashboard/stat-tile";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { Panel } from "~/components/ui/panel";
import {
	getAllTimeRange,
	monthsInRange,
	resolveDateRange,
} from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";
import {
	describeConcentrationKinds,
	describeConcentrationShare,
	describeOpportunityCost,
	describeReceiptBasis,
	discretionaryAnnualCents,
	formatConcentrationSharePercent,
	formatSharePercent,
	MIN_MONTHS_FOR_PROJECTION,
	opportunityCost,
	subcategoryDiversity,
} from "~/lib/insights";
import { buildMonthlyTrend, type MonthlyTrend } from "~/lib/monthly-trend";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";
import {
	getFirstReceiptDateForUser,
	getMonthlySpendForUserInRange,
	getProductSpendWithinSubcategoryForUserInRange,
	getReceiptCountForSubcategoryInRange,
	getRelevanceSplitInputsForUserInRange,
	getSpendingByStoreForUserInRange,
	getSpendingsByCategoryForUserInRange,
	getSpendingsByProductForUserInRange,
	getSpendingsBySubcategoryForUserInRange,
	getSubcategoryLabel,
	getTotalsForUserInRange,
} from "~/lib/receipts.server";
import {
	RELEVANCE_BUCKET_LABELS,
	RELEVANCE_BUCKETS,
	splitByRelevance,
} from "~/lib/relevance-buckets";
import { requireUser } from "~/lib/require-user.server";
import {
	buildChainBreakdown,
	type ChainBarRow,
	chainBreakdownToBarRows,
	describeChainCount,
	type StoreSpendInput,
} from "~/lib/store-chain";

import type { Route } from "./+types/dashboard";

const PERIOD_TABS = [
	{ id: "current-month", label: "Current month" },
	{ id: "3months", label: "3 months" },
	{ id: "6months", label: "6 months" },
	{ id: "12months", label: "12 months" },
	{ id: "all-time", label: "All time" },
	{ id: "custom", label: "Custom" },
] as const;

interface DrilldownRow {
	id: string;
	label: string;
	totalCents: number;
	meta: string;
}

interface Drilldown {
	level: 0 | 1 | 2;
	categoryId: string | null;
	categoryLabel: string;
	subcategoryId: string | null;
	subcategoryLabel: string;
	rows: DrilldownRow[];
	levelTotalCents: number;
	/**
	 * What this level is worth, and how much of its parent that is — the
	 * question drilling in actually asks. At the root there is no parent, so it
	 * falls back to the level total alone.
	 */
	levelSummary: string;
	drillHint: string;
	drillFooter: string;
	reconcileLine: string;
	emptyMessage: string;
}

async function loadDrilldown(
	userId: string,
	from: Date | undefined,
	to: Date | undefined,
	periodTotalCents: number,
	categoryIdParam: string | null,
	subcategoryIdParam: string | null,
): Promise<Drilldown> {
	if (subcategoryIdParam !== null) {
		const label = await getSubcategoryLabel(subcategoryIdParam);
		const categoryId = label?.categoryId ?? categoryIdParam;
		const categoryLabel = categoryId
			? (CATEGORY_DISPLAY_NAMES[categoryId as CategoryId] ?? categoryId)
			: "";
		const subcategoryLabel = label?.name ?? subcategoryIdParam;

		// The sibling rows are fetched for one number: the parent category total,
		// which is what turns "2,37 €" into "58% of Produce".
		const [productRows, receiptCount, siblingRows] = await Promise.all([
			getSpendingsByProductForUserInRange(userId, from, to, {
				subcategoryId: subcategoryIdParam,
			}),
			getReceiptCountForSubcategoryInRange(
				userId,
				subcategoryIdParam,
				from,
				to,
			),
			categoryId
				? getSpendingsBySubcategoryForUserInRange(userId, from, to, {
						categoryId,
					})
				: Promise.resolve([]),
		]);

		const rows = [...productRows]
			.sort((a, b) => b.totalCents - a.totalCents)
			.map((p) => ({
				id: p.id,
				label: p.name,
				totalCents: p.totalCents,
				meta: `${p.purchaseCount} ${p.purchaseCount === 1 ? "purchase" : "purchases"}`,
			}));
		const levelTotalCents = rows.reduce((sum, r) => sum + r.totalCents, 0);
		const parentTotalCents = siblingRows.reduce(
			(sum, r) => sum + r.totalCents,
			0,
		);

		return {
			level: 2,
			categoryId,
			categoryLabel,
			subcategoryId: subcategoryIdParam,
			subcategoryLabel,
			rows,
			levelTotalCents,
			levelSummary:
				parentTotalCents > 0 && categoryLabel
					? `${formatCurrency(levelTotalCents)} · ${formatSharePercent(levelTotalCents, parentTotalCents)}% of ${categoryLabel}`
					: `${formatCurrency(levelTotalCents)} at this level`,
			drillHint: "Deepest level",
			drillFooter: [
				`Products inside ${subcategoryLabel}, sorted by spend.`,
				describeReceiptBasis(receiptCount),
			]
				.filter(Boolean)
				.join(" "),
			reconcileLine: `Covers ${formatCurrency(levelTotalCents)} of ${formatCurrency(periodTotalCents)} at this level`,
			emptyMessage: "No product purchases here in this period.",
		};
	}

	if (categoryIdParam !== null) {
		const subcategoryRows = await getSpendingsBySubcategoryForUserInRange(
			userId,
			from,
			to,
			{ categoryId: categoryIdParam },
		);
		const rows = [...subcategoryRows]
			.sort((a, b) => b.totalCents - a.totalCents)
			.map((s) => ({
				id: s.subcategoryId,
				label: s.subcategoryName,
				totalCents: s.totalCents,
				meta: `${s.productCount} product${s.productCount === 1 ? "" : "s"}`,
			}));
		const levelTotalCents = rows.reduce((sum, r) => sum + r.totalCents, 0);
		const categoryLabel =
			CATEGORY_DISPLAY_NAMES[categoryIdParam as CategoryId] ?? categoryIdParam;

		return {
			level: 1,
			categoryId: categoryIdParam,
			categoryLabel,
			subcategoryId: null,
			subcategoryLabel: "",
			rows,
			levelTotalCents,
			// The parent here is the period itself, so the share is of all spend.
			levelSummary:
				periodTotalCents > 0
					? `${formatCurrency(levelTotalCents)} · ${formatSharePercent(levelTotalCents, periodTotalCents)}% of all spend`
					: `${formatCurrency(levelTotalCents)} at this level`,
			drillHint: "Click a bar again for products",
			drillFooter: `Subcategories inside ${categoryLabel}, sorted by spend.`,
			reconcileLine: `Covers ${formatCurrency(levelTotalCents)} of ${formatCurrency(periodTotalCents)} at this level`,
			emptyMessage: "No subcategory spending here in this period.",
		};
	}

	const categoryRows = await getSpendingsByCategoryForUserInRange(
		userId,
		from,
		to,
	);
	const rows = [...categoryRows]
		.sort((a, b) => b.totalCents - a.totalCents)
		.map((c) => ({
			id: c.categoryId,
			label:
				CATEGORY_DISPLAY_NAMES[c.categoryId as CategoryId] ?? c.categoryName,
			totalCents: c.totalCents,
			meta: `${c.subcategoryCount} subcategor${c.subcategoryCount === 1 ? "y" : "ies"}`,
		}));
	const coveredCents = rows.reduce((sum, r) => sum + r.totalCents, 0);
	const uncategorisedCents = Math.max(0, periodTotalCents - coveredCents);

	return {
		level: 0,
		categoryId: null,
		categoryLabel: "",
		subcategoryId: null,
		subcategoryLabel: "",
		rows,
		levelTotalCents: coveredCents,
		levelSummary: `${formatCurrency(coveredCents)} at this level`,
		drillHint: "Click a bar to see its subcategories",
		drillFooter: "Ten fixed categories, sorted by spend.",
		reconcileLine: `Covers ${formatCurrency(coveredCents)} of ${formatCurrency(periodTotalCents)} · ${formatCurrency(uncategorisedCents)} uncategorised`,
		emptyMessage: "No categorized spending in this period.",
	};
}

interface Mirror {
	rows: BarListRow[];
	thin: boolean;
}

/**
 * One row per subcategory with more than one product bought, ranked by how
 * concentrated it is (most one-sided first) rather than by spend — the
 * question the Mirror answers is "how much of this is one thing", not "how
 * much did this cost". A subcategory with only one product ever bought has
 * nothing to compare it against, so it never reaches the list.
 */
async function loadMirror(
	userId: string,
	from: Date | undefined,
	to: Date | undefined,
): Promise<Mirror> {
	const productRows = await getProductSpendWithinSubcategoryForUserInRange(
		userId,
		from,
		to,
	);
	const groups = subcategoryDiversity(productRows).filter(
		(g) => g.concentration.memberCount >= 2,
	);
	groups.sort((a, b) => b.concentration.topShare - a.concentration.topShare);

	const rows = groups.map(
		(g): BarListRow => ({
			id: g.id,
			label: g.name,
			value: g.concentration.topShare,
			amount: `${formatConcentrationSharePercent(g.concentration)}%`,
			meta: [
				describeConcentrationShare(g.concentration),
				describeConcentrationKinds(g.concentration),
			]
				.filter(Boolean)
				.join(" · "),
			tone: "neutral",
		}),
	);

	return { rows, thin: rows.length === 0 };
}

/**
 * "Groceries vs the rest" — the four relevance buckets as legend segments, in
 * relevance order (Groceries first, so `StackedBar` can split it from the rest).
 * Each percentage is a share of the period total (which the buckets reconcile
 * to, bar the breakdown's known overshoot) rather than of the bucket sum, so any
 * gap from 100% stays visible.
 */
function loadRelevanceSplit(
	inputs: Awaited<ReturnType<typeof getRelevanceSplitInputsForUserInRange>>,
	periodTotalCents: number,
): { segments: StackedSegment[]; totalCents: number } {
	const totals = splitByRelevance(inputs.receipts, inputs.lines);
	const totalCents = RELEVANCE_BUCKETS.reduce((sum, b) => sum + totals[b], 0);

	const segments = RELEVANCE_BUCKETS.map(
		(bucket): StackedSegment => ({
			id: bucket,
			label: RELEVANCE_BUCKET_LABELS[bucket],
			value: totals[bucket],
			amount: formatCurrency(totals[bucket]),
			percent:
				periodTotalCents > 0
					? `${((totals[bucket] / periodTotalCents) * 100).toFixed(1)}%`
					: "0%",
		}),
	);

	return { segments, totalCents };
}

interface SpendByChain {
	rows: ChainBarRow[];
	countText: string;
	hasData: boolean;
}

/**
 * "Spend by chain" — the period's store rows folded onto chains
 * (`app/lib/store-chain.ts`) and rendered through the shared `BarList`.
 * `getSpendingByStoreForUserInRange` sums the same column as the KPI and
 * `buildChainBreakdown` drops no cents, so the rows sum back to "Total spent".
 * Widths are max-relative — a ranking, with the tail collapsed, not a claim
 * about the whole.
 */
function loadSpendByChain(storeRows: StoreSpendInput[]): SpendByChain {
	const breakdown = buildChainBreakdown(storeRows);
	return {
		rows: chainBreakdownToBarRows(breakdown, formatCurrency),
		countText: describeChainCount(breakdown.rows),
		hasData: breakdown.rows.length > 0,
	};
}

type OpportunityView =
	| { state: "locked"; monthsObserved: number; monthsNeeded: number }
	| { state: "empty"; hasSpend: boolean }
	| {
			state: "ready";
			subcategoryName: string;
			headline: string;
			reference: string;
			body: string;
			meterFraction: number;
			meterCaption: string;
			meterValue: string;
			method: string;
	  };

/**
 * "One thing worth knowing" — the page's single emphasised card. It states the
 * largest discretionary grocery subcategory as an annualised figure priced in
 * Claude Pro. Groceries-only and deliberately outside the reconciliation
 * contract (see `docs/dashboard-design-audit.md` §4); the maths is all in
 * `insights.ts`. Locked until the selected window spans enough months for an
 * annualised projection to mean anything.
 */
async function loadOpportunity(
	userId: string,
	from: Date | undefined,
	to: Date | undefined,
	monthsObserved: number,
): Promise<OpportunityView> {
	if (monthsObserved < MIN_MONTHS_FOR_PROJECTION) {
		return {
			state: "locked",
			monthsObserved,
			monthsNeeded: MIN_MONTHS_FOR_PROJECTION,
		};
	}

	const subcategorySpend = await getSpendingsBySubcategoryForUserInRange(
		userId,
		from,
		to,
		{ pantryOnly: true },
	);
	const denominatorCents = discretionaryAnnualCents(
		subcategorySpend,
		monthsObserved,
	);
	const opportunity = opportunityCost(subcategorySpend, monthsObserved);
	// `opportunityCost` returns null both when nothing discretionary was bought
	// and when a year of it is too small to price — different messages.
	if (opportunity === null) {
		return { state: "empty", hasSpend: denominatorCents > 0 };
	}

	// No two categories share a discretionary subcategory name (see
	// `DISCRETIONARY_SUBCATEGORIES` in insights.ts), so matching by name lands
	// on the one row `opportunityCost` picked.
	const topRow = subcategorySpend.find(
		(r) => r.subcategoryName === opportunity.subcategoryName,
	);
	const receiptCount = topRow
		? await getReceiptCountForSubcategoryInRange(
				userId,
				topRow.subcategoryId,
				from,
				to,
				{ pantryOnly: true },
			)
		: 0;

	const meterFraction =
		denominatorCents > 0 ? opportunity.annualCents / denominatorCents : 0;
	const refMonthly = opportunity.reference.monthlyCents;

	return {
		state: "ready",
		subcategoryName: opportunity.subcategoryName,
		headline: `${formatCurrency(opportunity.annualCents)} a year on ${opportunity.subcategoryName}`,
		reference: describeOpportunityCost(opportunity),
		body: `${opportunity.subcategoryName} is your largest discretionary subcategory across ${receiptCount} receipt${
			receiptCount === 1 ? "" : "s"
		} in this period. Nothing wrong with it — this is just that spend stated as a year.`,
		meterFraction,
		meterCaption: `${Math.round(meterFraction * 100)}% of your ${formatCurrency(
			denominatorCents,
		)} annual discretionary spend`,
		meterValue: `${formatCurrency(opportunity.annualCents)} / ${formatCurrency(denominatorCents)}`,
		method: `${opportunity.reference.label} ${formatCurrency(refMonthly)}/month · ${formatCurrency(
			opportunity.annualCents,
		)} ÷ ${formatCurrency(refMonthly)} ≈ ${opportunity.referenceMonths} month${
			opportunity.referenceMonths === 1 ? "" : "s"
		}`,
	};
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const rangeParam = url.searchParams.get("range") ?? "current-month";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";
	const catParam = url.searchParams.get("cat");
	const categoryId = catParam && isValidCategoryId(catParam) ? catParam : null;
	const subcategoryId = url.searchParams.get("sub");

	const now = new Date();

	// The whole page is drawn from confirmed receipts; with none on record there
	// is nothing to chart and every query below would just return zeros, so the
	// route short-circuits to the empty state (see the audit doc §2.6).
	const firstReceiptDate = await getFirstReceiptDateForUser(user.id);
	if (firstReceiptDate === null) {
		return { ready: false as const };
	}

	let from: Date;
	let to: Date;
	let rangeLabel: string;
	if (rangeParam === "all-time") {
		({ from, to, label: rangeLabel } = getAllTimeRange(firstReceiptDate, now));
	} else {
		({
			from,
			to,
			label: rangeLabel,
		} = resolveDateRange(rangeParam, fromParam, toParam, now));
	}

	// The period's own span, not a fixed year-to-date divisor — so the average
	// moves with the tabs like everything else on the page. Pure, so
	// `loadOpportunity` (its only consumer) can join the parallel batch below.
	const periodMonths = monthsInRange(from, to);

	// None of these six depend on each other: the KPI totals, the Mirror, the
	// relevance-split inputs, the monthly trend, the store rows and the
	// opportunity card each hit the DB independently. Run them concurrently
	// rather than one `await` at a time. The breakdown stays sequential only
	// because its reconcile-line strings need the resolved period total — its
	// own queries don't, so there is more to overlap here if it ever matters.
	const [
		totals,
		mirror,
		relevanceInputs,
		monthlySpendRows,
		storeRows,
		opportunity,
	] = await Promise.all([
		getTotalsForUserInRange(user.id, from, to),
		loadMirror(user.id, from, to),
		getRelevanceSplitInputsForUserInRange(user.id, from, to),
		getMonthlySpendForUserInRange(user.id, from, to),
		getSpendingByStoreForUserInRange(user.id, from, to),
		loadOpportunity(user.id, from, to, periodMonths),
	]);

	const drilldown = await loadDrilldown(
		user.id,
		from,
		to,
		totals.totalSpentCents,
		categoryId,
		subcategoryId,
	);
	const relevanceSplit = loadRelevanceSplit(
		relevanceInputs,
		totals.totalSpentCents,
	);
	const monthlyTrend = buildMonthlyTrend(
		monthlySpendRows,
		from,
		to,
		rangeParam === "all-time",
		now,
	);
	const spendByChain = loadSpendByChain(storeRows);

	const avgMonthlySpentCents = totals.totalSpentCents / periodMonths;

	return {
		ready: true as const,
		totalSpentCents: totals.totalSpentCents,
		receiptCount: totals.receiptCount,
		itemCount: totals.itemCount,
		avgMonthlySpentCents,
		periodMonths,
		drilldown,
		mirror,
		relevanceSplit,
		monthlyTrend,
		spendByChain,
		opportunity,
		rangeLabel,
		rangeParam,
		customFrom: rangeParam === "custom" ? fromParam : "",
		customTo: rangeParam === "custom" ? toParam : "",
	};
}

/**
 * How many rows each long list shows before asking. The page used to render all
 * ten categories, every Mirror row and every chain at once, which is most of
 * what made it a single long scroll.
 */
const SPEND_BREAKDOWN_CAP = 6;
const MIRROR_CAP = 5;
const CHAIN_CAP = 5;

/** What the drill-down's rows are at each level, for its "show all" toggle. */
const DRILL_LEVEL_NOUNS = ["categories", "subcategories", "products"] as const;

/**
 * A `BarList` that shows `cap` rows and keeps the rest behind a toggle.
 *
 * The expanded flag is deliberately component state rather than a search param:
 * every `setSearchParams` on this route re-runs the whole loader — all six
 * period queries plus the drill-down's — so routing a disclosure toggle through
 * the URL would pay a full round trip to reveal rows the client already has.
 *
 * State is per-instance, so a caller whose rows change identity (the drill-down,
 * which swaps categories for subcategories for products) should pass a `key` to
 * remount it, or an expanded list will carry over into the next level.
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
	/** Plural, for the toggle: "Show all 10 categories". */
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

function OpportunityPanel({
	view,
	className,
}: {
	view: OpportunityView;
	className?: string;
}) {
	if (view.state === "ready") {
		return (
			<PanelCard
				className={className}
				tone="primary"
				emphasis="lead"
				title="One thing worth knowing"
				meta={
					// This card sits on the `bg-primary/10` tint, where /70 is a
					// marginal AA fail — its muted text uses /80.
					<span className="text-xs text-base-content/80">
						Annualised · {view.subcategoryName} subcategory
					</span>
				}
			>
				<div className="flex flex-col gap-4 px-5 py-5">
					<p className="font-semibold text-2xl leading-snug tracking-tight">
						{view.headline}
						<br />
						<span className="font-medium text-base-content/80 text-xl">
							{view.reference}
						</span>
					</p>
					<p className="text-base text-base-content/80">{view.body}</p>
					<div className="flex flex-col gap-2">
						<MetricBar fraction={view.meterFraction} />
						<div className="flex items-baseline justify-between gap-4">
							<span className="text-xs text-base-content/80">
								{view.meterCaption}
							</span>
							<span className="font-mono text-xs text-base-content/80">
								{view.meterValue}
							</span>
						</div>
					</div>
					<p className="font-mono text-xs text-base-content/80">
						{view.method}
					</p>
				</div>
			</PanelCard>
		);
	}

	if (view.state === "empty") {
		return (
			<PanelCard
				className={className}
				tone="dashed"
				title="One thing worth knowing"
			>
				<div className="flex max-w-2xl flex-col gap-2 px-5 py-6">
					<p className="text-base">
						{view.hasSpend
							? "Your discretionary grocery spend is too small this period to state as a year."
							: "No discretionary grocery spend to annualise this period."}
					</p>
					<p className="text-xs text-base-content/70">
						This card states your largest treat subcategory — Snacks, Cookies,
						Soft Drinks and the like — as a yearly figure, once a year of it
						adds up to something worth naming.
					</p>
				</div>
			</PanelCard>
		);
	}

	return (
		<PanelCard
			className={className}
			tone="dashed"
			title="One thing worth knowing"
			meta={
				<span className="badge badge-neutral badge-soft badge-sm">
					Needs {view.monthsNeeded} months
				</span>
			}
		>
			<div className="flex max-w-2xl flex-col gap-4 px-5 py-6">
				<p className="text-base">
					This one needs at least {view.monthsNeeded} months in view.
				</p>
				<p className="text-xs text-base-content/70">
					It states your largest discretionary subcategory as a yearly figure
					next to a price you'd recognise. Annualising a few weeks of shopping
					would mostly measure the weeks you happened to scan, so it waits for a
					wider window. Pick a longer period above — everything else on this
					page works now.
				</p>
				<div className="flex flex-col gap-2">
					<div className="flex items-baseline justify-between gap-4">
						<span className="font-medium text-xs">
							{view.monthsObserved} of {view.monthsNeeded} months in view
						</span>
					</div>
					<MetricBar fraction={view.monthsObserved / view.monthsNeeded} />
				</div>
			</div>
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
	// query-string navigation this page does (`drillInto`, `setRange`, ...),
	// pinning a stale confirmation to the dashboard indefinitely.
	const [showDiscardedBanner] = useState(
		() => searchParams.get("discarded") === "1",
	);
	// Runs once, off the URL this route mounted with — not on every
	// `searchParams`/`setSearchParams` identity change a later drill or range
	// switch produces.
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
		rangeLabel,
		rangeParam,
		customFrom,
		customTo,
		drilldown,
		mirror,
		relevanceSplit,
		monthlyTrend,
		spendByChain,
		opportunity,
	} = data;
	const [searchParams, setSearchParams] = useSearchParams();
	const navigation = useNavigation();
	const location = useLocation();
	// A period switch or a drill is a same-route reload: hold the current
	// render at reduced opacity while the next loader runs rather than flashing
	// a skeleton (audit doc §2.6). Same-path check so navigating away doesn't dim.
	const isReloading =
		navigation.state === "loading" &&
		navigation.location?.pathname === location.pathname;

	// Changing the period swaps every list's rows without remounting the tree, so
	// an expanded list would stay expanded over unrelated data — and could keep a
	// "Show fewer" state for a period with fewer rows than the cap. Keying the
	// capped lists on the period collapses them with it.
	const periodKey = `${rangeParam}-${customFrom}-${customTo}`;

	function drillInto(id: string) {
		const next = new URLSearchParams(searchParams);
		if (drilldown.level === 0) next.set("cat", id);
		else if (drilldown.level === 1) next.set("sub", id);
		setSearchParams(next, { preventScrollReset: true });
	}

	function goToRoot() {
		const next = new URLSearchParams(searchParams);
		next.delete("cat");
		next.delete("sub");
		setSearchParams(next, { preventScrollReset: true });
	}

	function goToCategory() {
		const next = new URLSearchParams(searchParams);
		next.delete("sub");
		// A bookmarked `?sub=` URL carries no `cat` of its own — the loader
		// still derives one (from the subcategory's own parent) to land on
		// level 1 rather than level 2, so the URL has to catch up to it here
		// or this button would drop straight to level 0 instead.
		if (drilldown.categoryId) next.set("cat", drilldown.categoryId);
		else next.delete("cat");
		setSearchParams(next, { preventScrollReset: true });
	}

	function goUp() {
		if (drilldown.level === 2) goToCategory();
		else if (drilldown.level === 1) goToRoot();
	}

	function setRange(range: string) {
		const next = new URLSearchParams(searchParams);
		next.set("range", range);
		next.delete("from");
		next.delete("to");
		setSearchParams(next, { replace: true });
	}

	function handleCustomApply(e: React.FormEvent<HTMLFormElement>) {
		e.preventDefault();
		const formData = new FormData(e.currentTarget);
		const from = (formData.get("customFrom") as string | null)?.trim();
		const to = (formData.get("customTo") as string | null)?.trim();
		if (from && to) {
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
	}

	return (
		<main
			aria-busy={isReloading}
			className={`mx-auto flex max-w-7xl flex-col gap-5 transition-opacity${
				isReloading ? " opacity-60" : ""
			}`}
		>
			<DashboardSmallScreenNote />
			{banner}

			<div className="flex flex-wrap items-end justify-between gap-6">
				<div>
					<h1 className="font-semibold text-2xl tracking-tight">
						What you bought
					</h1>
					<p className="mt-1 text-base-content/70 text-base">
						{rangeLabel} · every figure below is the sum of confirmed line
						items, not an estimate
					</p>
				</div>

				<div className="flex flex-col items-end gap-2">
					<div role="tablist" className="tabs tabs-box tabs-sm bg-base-200">
						{PERIOD_TABS.map((t) => (
							<button
								key={t.id}
								type="button"
								role="tab"
								className={`tab ${rangeParam === t.id ? "tab-active" : ""}`}
								onClick={() => setRange(t.id)}
							>
								{t.label}
							</button>
						))}
					</div>

					{rangeParam === "custom" && (
						<form
							onSubmit={handleCustomApply}
							className="flex flex-wrap items-end gap-2"
						>
							<label className="flex flex-col gap-1">
								<span className="font-mono text-xs text-base-content/70 uppercase tracking-wide">
									From
								</span>
								<input
									type="date"
									name="customFrom"
									className="input input-xs input-bordered w-32"
									defaultValue={customFrom}
								/>
							</label>
							<label className="flex flex-col gap-1">
								<span className="font-mono text-xs text-base-content/70 uppercase tracking-wide">
									To
								</span>
								<input
									type="date"
									name="customTo"
									className="input input-xs input-bordered w-32"
									defaultValue={customTo}
								/>
							</label>
							<button type="submit" className="btn btn-primary btn-xs">
								Apply
							</button>
						</form>
					)}
				</div>
			</div>

			<section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
				<StatTile
					label="Total spent"
					value={formatCurrency(data.totalSpentCents)}
					sub={`Across ${data.receiptCount} receipt${data.receiptCount === 1 ? "" : "s"} you reviewed and saved`}
				/>
				<StatTile
					label="Receipts"
					value={data.receiptCount}
					sub={`${data.itemCount.toLocaleString("en-IE")} line item${data.itemCount === 1 ? "" : "s"}, all confirmed by you`}
				/>
				<StatTile
					label="Average month"
					value={formatCurrency(data.avgMonthlySpentCents)}
					sub={
						data.periodMonths === 1
							? "This month so far"
							: `Over ${data.periodMonths} months`
					}
				/>
			</section>

			{/* Two columns from `lg`: each tall interactive panel is paired with a
			 * short one, so the page reads as four bands rather than seven stacked
			 * blocks. `items-start` keeps every panel its own height — stretching a
			 * 260px card to match a 600px neighbour is what made them look alike. */}
			<div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
				<PanelCard
					className="lg:col-span-7"
					emphasis="lead"
					title="Spend breakdown"
					meta={
						<span className="text-xs text-base-content/70">
							{drilldown.drillHint}
						</span>
					}
					footer={
						<div className="flex flex-wrap items-center justify-between gap-4">
							<div className="flex flex-col gap-0.5">
								<span className="font-mono text-xs text-base-content/70">
									{drilldown.reconcileLine}
								</span>
								<span className="text-xs text-base-content/70">
									{drilldown.drillFooter}
								</span>
							</div>
							{drilldown.level > 0 && (
								<button
									type="button"
									className="btn btn-outline btn-xs"
									onClick={goUp}
								>
									Back up one level
								</button>
							)}
						</div>
					}
				>
					<div className="flex flex-wrap items-center gap-2 px-5 pt-4 text-xs">
						<button
							type="button"
							className={`btn btn-xs ${
								drilldown.level === 0
									? "btn-ghost no-animation pointer-events-none font-medium"
									: "btn-outline"
							}`}
							onClick={goToRoot}
						>
							All categories
						</button>
						{drilldown.categoryId && (
							<>
								<span className="text-base-content/35">/</span>
								<button
									type="button"
									className={`btn btn-xs ${
										drilldown.level === 1
											? "btn-ghost no-animation pointer-events-none font-medium"
											: "btn-outline"
									}`}
									onClick={goToCategory}
								>
									{drilldown.categoryLabel}
								</button>
							</>
						)}
						{drilldown.subcategoryId && (
							<>
								<span className="text-base-content/35">/</span>
								<button
									type="button"
									className="btn btn-ghost no-animation pointer-events-none btn-xs font-medium"
								>
									{drilldown.subcategoryLabel}
								</button>
							</>
						)}
						<span className="grow" />
						<span className="font-mono text-xs text-base-content/70">
							{drilldown.levelSummary}
						</span>
					</div>

					<div className="px-5 py-4">
						{drilldown.rows.length > 0 ? (
							<CappedBarList
								key={`${periodKey}-${drilldown.level}-${drilldown.categoryId ?? ""}-${drilldown.subcategoryId ?? ""}`}
								cap={SPEND_BREAKDOWN_CAP}
								noun={DRILL_LEVEL_NOUNS[drilldown.level]}
								rows={drilldown.rows.map(
									(row): BarListRow => ({
										id: row.id,
										label: row.label,
										amount: formatCurrency(row.totalCents),
										value: row.totalCents,
										meta: row.meta,
									}),
								)}
								onSelect={drilldown.level < 2 ? drillInto : undefined}
							/>
						) : (
							<p className="text-base text-base-content/70">
								{drilldown.emptyMessage}
							</p>
						)}
					</div>
				</PanelCard>

				{/* The two short panels share the column beside Spend breakdown, which
				 * is twice their height — side by side they left it half empty. */}
				<div className="flex flex-col gap-5 lg:col-span-5">
					<OpportunityPanel view={opportunity} />
					<PanelCard
						emphasis="quiet"
						title="Groceries vs the rest"
						meta={
							<span className="text-xs text-base-content/70">{rangeLabel}</span>
						}
						footer={
							<p className="max-w-3xl text-xs text-base-content/70">
								Relevance buckets, not categories: Household gathers the
								Cleaning and Personal categories; Food service and Other are
								whole receipts you marked non-grocery at review. Anything you
								kept counting sits in Groceries.
							</p>
						}
					>
						{relevanceSplit.totalCents > 0 ? (
							<div className="flex flex-col gap-4 px-4 py-3">
								<StackedBar segments={relevanceSplit.segments} />
								<StackedBarLegend segments={relevanceSplit.segments} />
							</div>
						) : (
							<p className="px-5 py-6 text-base text-base-content/70">
								No spend in this period to split.
							</p>
						)}
					</PanelCard>
				</div>

				<PanelCard
					className="lg:col-span-7"
					title="The Mirror"
					meta={
						<span className="text-xs text-base-content/70">
							How much of each subcategory is one product
						</span>
					}
					footer={
						!mirror.thin && (
							<span className="text-xs text-base-content/70">
								"Kinds by spend" is an effective count (inverse-Simpson) — 1.5
								of 3 means three products exist, but spend behaves like about
								1.5 of them.
							</span>
						)
					}
				>
					{mirror.thin ? (
						<div className="flex max-w-2xl flex-col gap-2 px-5 py-6">
							<p className="text-base">
								Not enough repeat purchases yet to reflect anything back.
							</p>
							<p className="text-xs text-base-content/70">
								The Mirror asks how much of a subcategory goes to one product —
								which needs a subcategory you've bought from more than once or
								twice. Scanning more receipts will fill it in.
							</p>
						</div>
					) : (
						<>
							<div className="flex flex-col gap-1.5 px-5 pt-3.5">
								<p className="max-w-3xl text-xs text-base-content/70">
									One row per subcategory, ranked by how concentrated it is. A
									high share isn't better or worse than a low one — it just says
									you buy the same thing.
								</p>
								<p className="max-w-3xl text-xs text-base-content/70">
									Groceries only — receipts and items marked non-grocery during
									review are left out here.
								</p>
							</div>
							<div className="px-5 py-4">
								<CappedBarList
									key={periodKey}
									rows={mirror.rows}
									cap={MIRROR_CAP}
									noun="subcategories"
									scale="ratio"
								/>
							</div>
						</>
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
							branches of one chain fold together. Independent shops and market
							stalls are grouped and muted — they're one row by necessity, not
							by size.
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

				{/* Full width at the foot: twelve months of columns need the room, and
				 * it is the one panel read left-to-right rather than as a ranked list. */}
				<MonthlyTrendPanel trend={monthlyTrend} className="lg:col-span-12" />
			</div>
		</main>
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
