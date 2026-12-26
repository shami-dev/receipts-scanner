import { type ReactNode, useState } from "react";
import { CategoryBars } from "~/components/dashboard/category-bars";
import { CategoryFilterMenu } from "~/components/dashboard/category-filter-menu";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { MonthlySpendingPanel } from "~/components/dashboard/monthly-spending-panel";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import { SpendingHeader } from "~/components/dashboard/spending-header";
import { StoreList } from "~/components/dashboard/store-list";
import { SubcategoryList } from "~/components/dashboard/subcategory-list";
import { ThemeMenu } from "~/components/theme-menu";
import { Badge } from "~/components/ui/badge";
import { UserMenu } from "~/components/user-menu";
import {
	buildCategoryBreakdown,
	type CategoryBreakdown,
	type CategorySpendInput,
} from "~/lib/category-breakdown";
import { formatCurrency } from "~/lib/format";
import {
	buildMonthlyColumns,
	buildPeriodComparison,
	type MonthlySpending,
	type MonthlySpendRow,
	type PeriodComparison,
	resolveComparisonPlan,
} from "~/lib/period-comparison";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	type CategoryId,
} from "~/lib/receipt-taxonomy";
import type { DashboardPeriod } from "~/lib/receipts-link";
import {
	buildChainBreakdown,
	buildStoreTableRows,
	type StoreSpendInput,
} from "~/lib/store-chain";
import {
	buildSubcategoryBreakdown,
	type SubcategorySpendInput,
} from "~/lib/subcategory-breakdown";
import type { SubcategoryItem } from "~/lib/subcategory-items";

import type { Route } from "./+types/dev.flow-c";

/**
 * A dev-only catalogue of the Flow C (`/dashboard`) primitives, built from the
 * `app/components/dashboard/` set and the canvas's own seed data. There is no
 * component test harness in this repo, so this is the only way to review the
 * visual work before the route is wired.
 *
 * The seed matches `docs/design/flow-c-dashboard.dc.html` at the 12-month
 * period (`k = 1`): 128 receipts, €4 900,40 total. Money is integer cents.
 */
export async function loader(_: Route.LoaderArgs) {
	if (!import.meta.env.DEV) {
		throw new Response("Not Found", { status: 404 });
	}
	return null;
}

const eur = (cents: number) => formatCurrency(cents);

// ---- seed (integer cents) --------------------------------------------------

const CATEGORIES: [string, number, number][] = [
	["Fruit & Vegetables", 98_620, 3],
	["Dairy", 74_255, 5],
	["Meat", 69_840, 4],
	["Pantry", 65_130, 5],
	["Bakery", 41_285, 3],
	["Beverages", 35_860, 4],
	["Other", 30_200, 2],
	["Cleaning", 26_840, 3],
	["Frozen", 24_615, 3],
	["Personal", 17_210, 3],
];
const CATEGORY_SUM = CATEGORIES.reduce((sum, [, v]) => sum + v, 0); // 483_855
const PERIOD_TOTAL = 490_040;
const UNCATEGORISED_CENTS = PERIOD_TOTAL - CATEGORY_SUM; // 6_185

// One cents figure per category, in taxonomy order, plus the uncategorised
// remainder — enough to show every `--cat-*` token at a realistic spread
// (a fat leader, a long tail, one bar under 1%).
const CATEGORY_CENTS: Record<CategoryId, number> = {
	PRODUCE: 89_170,
	MEAT_SEAFOOD: 74_255,
	DAIRY: 69_840,
	PANTRY: 65_130,
	BAKERY: 41_285,
	BEVERAGES: 35_860,
	SNACKS: 30_200,
	FROZEN: 26_840,
	NUTRITION: 24_615,
	DELI: 17_210,
	BABY: 9_450,
	OTHER: 1_100,
};
/** Seed rows for these categories, in the shape the aggregate query returns. */
const categoryRows = (ids: readonly CategoryId[]): CategorySpendInput[] =>
	ids.map((id) => ({
		categoryId: id,
		categoryName: CATEGORY_DISPLAY_NAMES[id],
		totalCents: CATEGORY_CENTS[id],
	}));

// By category runs through the real builder, at a few row counts: twelve (the
// taxonomy ceiling), seven (its remainder outspends Snacks and still comes
// last), four, and a period whose receipts have no itemised lines at all.
const FULL_CATEGORIES = buildCategoryBreakdown(
	categoryRows(CATEGORY_IDS),
	PERIOD_TOTAL,
);
const CATEGORY_DATASETS: { name: string; breakdown: CategoryBreakdown }[] = [
	{ name: "12 categories + remainder", breakdown: FULL_CATEGORIES },
	{
		name: "7 categories + remainder",
		breakdown: buildCategoryBreakdown(
			categoryRows([
				"PRODUCE",
				"MEAT_SEAFOOD",
				"DAIRY",
				"PANTRY",
				"BAKERY",
				"BEVERAGES",
				"SNACKS",
			]),
			450_000,
		),
	},
	{
		name: "4 categories",
		breakdown: buildCategoryBreakdown(
			categoryRows(["PRODUCE", "MEAT_SEAFOOD", "DAIRY", "BAKERY"]),
			284_000,
		),
	},
	{ name: "Remainder only", breakdown: buildCategoryBreakdown([], 12_480) },
];

/** By category as the route renders it — click-to-filter included. */
function CategoryPanel({ breakdown }: { breakdown: CategoryBreakdown }) {
	const [categoryId, setCategoryId] = useState("");
	return (
		<PanelCard title="By category" insetX="px-3 sm:px-4">
			<div>
				<CategoryBars
					bars={breakdown.bars}
					activeCategoryId={categoryId}
					onCategoryClick={(id) =>
						setCategoryId((current) => (current === id ? "" : id))
					}
				/>
			</div>
		</PanelCard>
	);
}

// "Monthly spending" runs its seed through the real resolver and builder,
// pinned to a fixed "today" so the gallery renders the same frames whenever it
// is opened: 18 September 2026, that month still in progress.
const MONTH_NOW = new Date(2026, 8, 18);
const FIRST_RECEIPT = new Date(2025, 0, 12);

/** Whole calendar months, 1-based, as the period picker resolves them. */
const wholeMonths = (
	from: [year: number, month: number],
	to: [year: number, month: number],
) => ({
	from: new Date(from[0], from[1] - 1, 1),
	to: new Date(to[0], to[1], 0, 23, 59, 59, 999),
});

/** A month's spend for the average — the same €300 every month from `from`. */
function flatMonths(
	from: [year: number, month: number],
	to: [year: number, month: number],
): MonthlySpendRow[] {
	const rows: MonthlySpendRow[] = [];
	for (let i = from[0] * 12 + from[1] - 1; i <= to[0] * 12 + to[1] - 1; i++) {
		rows.push({
			monthKey: `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
			totalCents: 30_000,
			receiptCount: 3,
		});
	}
	return rows;
}

interface DemoTotals {
	cents: number;
	receipts: number;
}

function comparisonCase(
	rangeId: string,
	span: { from: Date; to: Date },
	selected: DemoTotals,
	comparison: DemoTotals | null,
	monthlyRows: MonthlySpendRow[] = [],
	now: Date = MONTH_NOW,
): PeriodComparison {
	const plan = resolveComparisonPlan(rangeId, span, now, FIRST_RECEIPT);
	const built = buildPeriodComparison({
		plan,
		selectedTotals: {
			totalSpentCents: selected.cents,
			receiptCount: selected.receipts,
		},
		comparisonTotals: comparison && {
			totalSpentCents: comparison.cents,
			receiptCount: comparison.receipts,
		},
		monthlyRows,
		topSpend: { label: "Fruit & Vegetables", cents: 89_170 },
		firstReceiptDate: FIRST_RECEIPT,
		now,
	});
	if (!built) throw new Error("gallery comparison case has no receipts");
	return built;
}

const THIS_MONTH = { from: new Date(2026, 8, 1), to: MONTH_NOW };

/** One of each state the panel draws. */
const COMPARISON_CASES: { name: string; comparison: PeriodComparison }[] = [
	{
		name: "This month — €56.27 so far against €11.04 on the same dates (small base: no percentage)",
		comparison: comparisonCase(
			"current-month",
			THIS_MONTH,
			{ cents: 5_627, receipts: 3 },
			{ cents: 1_104, receipts: 1 },
		),
	},
	{
		name: "This month — 95% below, but on 1 receipt against 18: the counts say so",
		comparison: comparisonCase(
			"current-month",
			THIS_MONTH,
			{ cents: 1_500, receipts: 1 },
			{ cents: 30_000, receipts: 18 },
		),
	},
	{
		name: "This month — within 1%: about the same",
		comparison: comparisonCase(
			"current-month",
			THIS_MONTH,
			{ cents: 9_850, receipts: 3 },
			{ cents: 9_800, receipts: 2 },
		),
	},
	{
		name: "Last month — both complete, so both columns are solid",
		comparison: comparisonCase(
			"last-month",
			wholeMonths([2026, 8], [2026, 8]),
			{ cents: 666, receipts: 1 },
			{ cents: 1_075, receipts: 1 },
		),
	},
	{
		name: "Last 30 days — 20 Aug - 18 Sept against the 30 days before",
		comparison: comparisonCase(
			"last-30-days",
			{ from: new Date(2026, 7, 20), to: MONTH_NOW },
			{ cents: 23_870, receipts: 6 },
			{ cents: 21_000, receipts: 5 },
		),
	},
	{
		name: "Last 3 months — includes September, so “to date”; two completed months, no average yet",
		comparison: comparisonCase(
			"3months",
			{ from: new Date(2026, 6, 1), to: MONTH_NOW },
			{ cents: 64_100, receipts: 14 },
			{ cents: 59_400, receipts: 12 },
			flatMonths([2026, 7], [2026, 9]),
		),
	},
	{
		name: "Year to date — 1 Jan - 18 Sept against the same dates last year, labelled by year",
		comparison: comparisonCase(
			"year-to-date",
			{ from: new Date(2026, 0, 1), to: MONTH_NOW },
			{ cents: 284_000, receipts: 60 },
			{ cents: 260_500, receipts: 51 },
			flatMonths([2026, 1], [2026, 9]),
		),
	},
	{
		name: "Last 12 months on 25 December — each side sits in one calendar year, so labelled by year",
		comparison: comparisonCase(
			"12months",
			{ from: new Date(2026, 0, 1), to: new Date(2026, 11, 25) },
			{ cents: 360_000, receipts: 36 },
			{ cents: 329, receipts: 1 },
			flatMonths([2026, 1], [2026, 12]),
			new Date(2026, 11, 25),
		),
	},
	{
		name: "Last 12 months in September — each side crosses a year end, so the bars are named, not dated",
		comparison: comparisonCase(
			"12months",
			{ from: new Date(2025, 9, 1), to: MONTH_NOW },
			{ cents: 284_000, receipts: 60 },
			{ cents: 260_500, receipts: 51 },
			flatMonths([2025, 10], [2026, 9]),
		),
	},
	{
		name: "Custom 12–28 Aug — 17 days against the 17 before",
		comparison: comparisonCase(
			"custom",
			{ from: new Date(2026, 7, 12), to: new Date(2026, 7, 28) },
			{ cents: 8_430, receipts: 4 },
			{ cents: 9_850, receipts: 3 },
		),
	},
	{
		name: "All time — no comparison, lifetime context instead",
		comparison: comparisonCase(
			"all-time",
			{ from: FIRST_RECEIPT, to: MONTH_NOW },
			{ cents: 490_040, receipts: 128 },
			null,
		),
	},
	{
		name: "No prior data — the comparison span holds no receipts",
		comparison: comparisonCase(
			"current-month",
			THIS_MONTH,
			{ cents: 5_627, receipts: 3 },
			{ cents: 0, receipts: 0 },
		),
	},
];

/** Last 6 months' spend, April to September — one row per month that has receipts. */
function monthRows(cents: Partial<Record<number, number>>): MonthlySpendRow[] {
	return Object.entries(cents).map(([month, totalCents]) => ({
		monthKey: `2026-${month.padStart(2, "0")}`,
		totalCents: totalCents ?? 0,
		receiptCount: Math.max(1, Math.round((totalCents ?? 0) / 5_000)),
	}));
}

function monthsCase(
	rows: MonthlySpendRow[],
	{
		now = MONTH_NOW,
		firstReceipt = FIRST_RECEIPT,
	}: { now?: Date; firstReceipt?: Date } = {},
): MonthlySpending {
	const span = { from: new Date(2026, 3, 1), to: now };
	const built = buildMonthlyColumns({
		plan: resolveComparisonPlan("6months", span, now, firstReceipt),
		selectedTotals: {
			totalSpentCents: rows.reduce((sum, row) => sum + row.totalCents, 0),
			receiptCount: rows.reduce((sum, row) => sum + row.receiptCount, 0),
		},
		monthlyRows: rows,
		firstReceiptDate: firstReceipt,
		now,
	});
	if (!built) throw new Error("gallery months case has no receipts");
	return built;
}

/** Last 6 months, one column per month — each state it draws. */
const MONTHS_CASES: { name: string; spending: MonthlySpending }[] = [
	{
		name: "Last 6 months — one column per month, September to date; five closed months, so the average is quoted",
		spending: monthsCase(
			monthRows({
				4: 28_450,
				5: 31_210,
				6: 26_890,
				7: 33_740,
				8: 29_960,
				9: 14_380,
			}),
		),
	},
	{
		name: "Last 6 months — June had no receipts: its slot and label stay, with no column",
		spending: monthsCase(
			monthRows({ 4: 28_450, 5: 31_210, 7: 33_740, 8: 29_960, 9: 14_380 }),
		),
	},
	{
		name: "Last 6 months — first receipt on 14 Jul: earlier months are empty, and one closed month is too few for an average",
		spending: monthsCase(monthRows({ 7: 18_200, 8: 29_960, 9: 14_380 }), {
			firstReceipt: new Date(2026, 6, 14),
		}),
	},
	{
		name: "Last 6 months — on 30 Sept nothing is in progress: no hatch, and the strip is down to the average",
		spending: monthsCase(
			monthRows({
				4: 28_450,
				5: 31_210,
				6: 26_890,
				7: 33_740,
				8: 29_960,
				9: 30_120,
			}),
			{ now: new Date(2026, 8, 30, 12) },
		),
	},
	{
		name: "Last 6 months — four-figure months: the widest printed figures",
		spending: monthsCase(
			monthRows({
				4: 128_450,
				5: 141_210,
				6: 99_890,
				7: 133_740,
				8: 152_960,
				9: 64_380,
			}),
		),
	},
];

// Store-level rows run through the real folder and the real per-trip
// arithmetic, so the gallery cannot drift from the route: the branch strings
// collapse onto chains and the five independents below the share threshold
// group into one muted tail row.
const STORE_SPEND: StoreSpendInput[] = [
	{
		storeName: "Continente Colombo",
		storeAddress: null,
		totalCents: 121_140,
		receiptCount: 31,
	},
	{
		storeName: "CONTINENTE BOM DIA BENFICA",
		storeAddress: null,
		totalCents: 80_756,
		receiptCount: 21,
	},
	{
		storeName: "PINGO DOCE - LOJA 0421",
		storeAddress: null,
		totalCents: 131_331,
		receiptCount: 34,
	},
	{
		storeName: "Lidl Alvalade",
		storeAddress: null,
		totalCents: 85_267,
		receiptCount: 22,
	},
	{
		storeName: "Auchan de Alfragide",
		storeAddress: null,
		totalCents: 45_574,
		receiptCount: 13,
	},
	{
		storeName: "FRUTARIA CENTRAL",
		storeAddress: null,
		totalCents: 8_420,
		receiptCount: 2,
	},
	{
		storeName: "TALHO DO BAIRRO",
		storeAddress: null,
		totalCents: 6_910,
		receiptCount: 2,
	},
	{
		storeName: "MERCEARIA SÃO BENTO",
		storeAddress: null,
		totalCents: 5_240,
		receiptCount: 1,
	},
	{
		storeName: "PADARIA PORTUGUESA SALDANHA",
		storeAddress: null,
		totalCents: 3_180,
		receiptCount: 1,
	},
	{
		storeName: "FEIRA DE CARCAVELOS",
		storeAddress: null,
		totalCents: 2_222,
		receiptCount: 1,
	},
];
const STORE_BREAKDOWN = buildChainBreakdown(STORE_SPEND);
const STORES = buildStoreTableRows(STORE_BREAKDOWN);

// A single sub-threshold independent keeps its own name and row rather than
// being grouped, and still gets a rank alongside the recognised chain.
const STORES_LONE_INDEPENDENT = buildStoreTableRows(
	buildChainBreakdown([
		{
			storeName: "PINGO DOCE - LOJA 0421",
			storeAddress: null,
			totalCents: 131_331,
			receiptCount: 34,
		},
		{
			storeName: "FRUTARIA CENTRAL",
			storeAddress: null,
			totalCents: 8_420,
			receiptCount: 2,
		},
	]),
);

// No recognised chain at all: each independent is above the tail threshold on
// its own, so every row is named and ranked.
const STORES_INDEPENDENTS_ONLY = buildStoreTableRows(
	buildChainBreakdown([
		{
			storeName: "FRUTARIA CENTRAL",
			storeAddress: null,
			totalCents: 8_420,
			receiptCount: 2,
		},
		{
			storeName: "TALHO DO BAIRRO",
			storeAddress: null,
			totalCents: 6_910,
			receiptCount: 2,
		},
		{
			storeName: "MERCEARIA SÃO BENTO",
			storeAddress: null,
			totalCents: 5_240,
			receiptCount: 1,
		},
	]),
);

// The opposite extreme: no recognised chain, and no single independent
// reaches the tail threshold either, so the whole period folds into one
// unranked grouped row.
const STORES_ALL_GROUPED = buildStoreTableRows(
	buildChainBreakdown(
		Array.from({ length: 25 }, (_, i) => ({
			storeName: `Corner shop ${i + 1}`,
			storeAddress: null,
			totalCents: 100 + i,
			receiptCount: 1,
		})),
	),
);

// Subcategory cents run through the real builder, so the gallery shows the
// route's own ranking, tie-break and share arithmetic. `HOUSEHOLD` is off the
// current vocabulary on purpose: it keeps its stored name and loses its glyph.
const SUBCATEGORY_SEED: [string, string, string, number][] = [
	["PRODUCE", "Fruit & Vegetables", "Fresh Fruit", 11_240],
	["DAIRY", "Dairy & Eggs", "Cheese", 7_160],
	["SNACKS", "Snacks", "Chocolate & Sweets", 5_830],
	["MEAT_SEAFOOD", "Meat & Fish", "Fresh Poultry", 5_490],
	["MEAT_SEAFOOD", "Meat & Fish", "Fresh Fish & Seafood", 4_820],
	["BAKERY", "Bakery", "Bread & Rolls", 4_110],
	["BEVERAGES", "Drinks", "Coffee & Tea", 3_380],
	["PRODUCE", "Fruit & Vegetables", "Fresh Vegetables", 3_050],
	["PANTRY", "Pantry", "Sauces, Oils & Vinegar", 2_140],
	["HOUSEHOLD", "Household", "Cleaning", 1_180],
];
const SUBCATEGORY_SPEND: SubcategorySpendInput[] = SUBCATEGORY_SEED.map(
	([categoryId, categoryName, subcategoryName, totalCents]) => ({
		categoryId,
		categoryName,
		subcategoryId: `sub-${subcategoryName}`,
		subcategoryName,
		totalCents,
	}),
);
const SUBCATEGORIES = buildSubcategoryBreakdown(
	SUBCATEGORY_SPEND,
	PERIOD_TOTAL / 4,
);

// Stands in for `resources/subcategory-items`, which the gallery has no user
// session to call as. Every row gets an entry — even an empty one — so
// `SubcategoryList` never falls back to a real fetch for any of them; only
// Cheese's is seeded, every other row shows the empty case.
const CHEESE_ITEMS: SubcategoryItem[] = [
	{ id: "p1", name: "Gouda slices", totalCents: 2_240, purchaseCount: 8 },
	{ id: "p2", name: "Parmesan wedge", totalCents: 1_810, purchaseCount: 5 },
	{ id: "p3", name: "Mozzarella", totalCents: 1_460, purchaseCount: 9 },
	{ id: "p4", name: "Feta", totalCents: 930, purchaseCount: 3 },
];
const SUBCATEGORY_ITEMS: Record<string, SubcategoryItem[]> = Object.fromEntries(
	SUBCATEGORY_SPEND.map((row) => [
		row.subcategoryId,
		row.subcategoryId === "sub-Cheese" ? CHEESE_ITEMS : [],
	]),
);

/** The gallery has no dashboard URL of its own — a stand-in period for the
 *  `/receipts` links this panel builds. */
const DEMO_PERIOD: DashboardPeriod = {
	rangeParam: "3months",
	customFrom: "",
	customTo: "",
};

/**
 * The full "By subcategory" panel — filter and list together, since the real
 * `CategoryFilterMenu` needs somewhere to write its choice to scope the rows
 * beside it. Passes `SUBCATEGORY_ITEMS` as every row's `preloadedItems`,
 * standing in for the dashboard loader's real SSR preload.
 */
function SubcategoryPanelDemo() {
	const [categoryId, setCategoryId] = useState("");
	const rows =
		categoryId === ""
			? SUBCATEGORIES.rows
			: SUBCATEGORIES.rows.filter((row) => row.categoryId === categoryId);

	return (
		<PanelCard
			title="Top subcategories"
			meta={
				<CategoryFilterMenu
					categories={SUBCATEGORIES.categories}
					activeId={categoryId}
					onChange={setCategoryId}
				/>
			}
		>
			<div>
				<SubcategoryList
					rows={rows}
					cap={7}
					period={DEMO_PERIOD}
					fromIso=""
					toIso=""
					preloadedItems={SUBCATEGORY_ITEMS}
				/>
			</div>
		</PanelCard>
	);
}

/** The period picker's face — the gallery has no route for it to navigate. */
function GalleryPicker({ label = "September 2026" }: { label?: string }) {
	return (
		<DateRangePicker
			activeId="current-month"
			buttonLabel={label}
			customFrom=""
			customTo=""
			presetHref={() => "#"}
			customRangeParams={new URLSearchParams()}
		/>
	);
}

// ---- gallery --------------------------------------------------------------

function Block({
	title,
	note,
	children,
}: {
	title: string;
	note: string;
	children: ReactNode;
}) {
	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-1">
				<h2 className="font-mono text-xs uppercase tracking-widest text-base-content/70">
					{title}
				</h2>
				<p className="max-w-3xl text-sm text-base-content/70">{note}</p>
			</div>
			{children}
		</section>
	);
}

export default function DevFlowC() {
	return (
		<div className="min-h-screen bg-wash text-base-content">
			<div className="sticky top-0 z-30 border-hairline border-b bg-base-100">
				<div className="mx-auto flex max-w-7xl flex-col px-6 py-3 leading-tight">
					<span className="font-semibold text-sm">
						Flow C — Dashboard primitives
					</span>
					<span className="font-mono text-xs text-base-content/70">
						dev catalogue · not shipped · seed matches the canvas at 12 months
					</span>
				</div>
			</div>

			{/* The dashboard's own frame — a base-100 ground, the layout's `p-4`, a
			 * `max-w-7xl` column — so the 2×2 below breaks at the same widths and
			 * lands at the same panel sizes as `/dashboard`. The primitives further
			 * down sit in a narrower column. */}
			<div className="border-hairline border-b bg-base-100 p-4">
				<div className="mx-auto flex max-w-7xl flex-col gap-12 py-6">
					<Block
						title="SpendingHeader"
						note="The dashboard's sticky header: the period's name and picker share a row, the total sits large underneath (By category's total, so it equals the sum of the bars), and a receipts · items caption trails it — all at every width, the picker at its natural size beside the title. The second copy carries the comparison box that stands in for “Monthly spending”'s strip on a phone (below sm only). The third copy is mid-reload — the total dims with the panels — and carries a custom range's label, the longest the picker shows. Each copy sits in a pt-4 so its -mx-3 -mt-4 (-mx-4 from sm) breaks out exactly as it does from the app layout's own responsive inset. The picker here is inert."
					>
						<div className="flex flex-col gap-5">
							<div className="pt-4">
								<SpendingHeader
									title="March–May spending"
									totalCents={PERIOD_TOTAL}
									caption="1 Mar-31 May 2024 · 128 receipts · 641 items"
									isReloading={false}
									picker={<GalleryPicker />}
								/>
							</div>
							<div className="pt-4">
								<SpendingHeader
									title="September spending"
									totalCents={1_500}
									caption="1–18 Sept 2026 · 1 receipt · 4 items"
									isReloading={false}
									headline={COMPARISON_CASES[1].comparison.headline}
									picker={<GalleryPicker />}
								/>
							</div>
							<div className="pt-4">
								<SpendingHeader
									title="Spending"
									totalCents={PERIOD_TOTAL}
									caption="1 Mar-31 May 2024 · 128 receipts · 641 items"
									isReloading
									picker={<GalleryPicker label="Mar 1, 2024 – May 31, 2024" />}
								/>
							</div>
						</div>
					</Block>

					<Block
						title="Dashboard grid"
						note="The route's composition on the gallery seed: a 2×2 from lg (By category | By subcategory, then By store | By month), stacked in that order below it. Rows stretch, so side-by-side panels are one height; every header is 56px, so their rules align; every body matches its header's inset — px-4, except By category, which narrows to px-3 below sm — so a title and its content start at one x."
					>
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							<CategoryPanel breakdown={FULL_CATEGORIES} />
							<SubcategoryPanelDemo />
							<PanelCard title="Where you shopped">
								<StoreList rows={STORES} period={DEMO_PERIOD} />
							</PanelCard>
							<MonthlySpendingPanel spending={COMPARISON_CASES[0].comparison} />
						</div>
					</Block>

					<Block
						title="Dashboard grid — empty period"
						note="A period with no receipts in it, like a custom January 2026 for an account whose first receipt is from August 2026 — the case on production. Every panel keeps its title, drops its meta and renders PanelEmpty, so the four frames are one size. By month runs back from the period's end, so for an empty period after the first receipt it would still have a body; this one ends before any receipt, so it is empty too."
					>
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							<PanelCard title="By category" insetX="px-3 sm:px-4">
								<PanelEmpty insetX="px-3 sm:px-4">
									No spend in this period to break down.
								</PanelEmpty>
							</PanelCard>
							<PanelCard title="Top subcategories">
								<PanelEmpty>
									No categorised lines in this period to rank.
								</PanelEmpty>
							</PanelCard>
							<PanelCard title="Where you shopped">
								<PanelEmpty>No receipts in this period to group.</PanelEmpty>
							</PanelCard>
							<MonthlySpendingPanel spending={null} />
						</div>
					</Block>
					<Block
						title="CategoryBars"
						note="By category: one row per category ranked by spend, the uncategorised remainder always last and hatched rather than filled. Name, a bar scaled to the longest one, the amount and its share, every figure printed, permanently — nothing here waits on a hover. The name column is a fixed 5.5rem below sm (10rem from it), so bars start at the same x whatever the row's name length; a name past that truncates, with no hover fallback — its accessible name still carries the full text. The bar keeps a minmax(1.5rem, 1fr) floor below sm so it stays visible at a 320px panel, this app's floor, instead of collapsing to 0px against a fixed name plus the amount and share columns. Click a real category to filter By subcategory to it, click again to clear. One row shape at every width — a 343px phone panel, a half panel at 1024px (486px), a half panel at the 1280px cap (630px), and full width. Shown on base-100, the ground the palette is validated against."
					>
						<div className="flex flex-col gap-8">
							{CATEGORY_DATASETS.map(({ name, breakdown }) => (
								<div key={name} className="flex flex-col gap-3">
									<h3 className="font-mono text-base-content/70 text-xs">
										{name}
									</h3>
									<div className="flex flex-wrap items-start gap-5">
										<div className="w-full max-w-[343px]">
											<CategoryPanel breakdown={breakdown} />
										</div>
										<div className="w-full max-w-[486px]">
											<CategoryPanel breakdown={breakdown} />
										</div>
										<div className="w-full max-w-[630px]">
											<CategoryPanel breakdown={breakdown} />
										</div>
									</div>
									<CategoryPanel breakdown={breakdown} />
								</div>
							))}
						</div>
					</Block>
				</div>
			</div>

			<div className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-10">
				<Block
					title="PanelCard"
					note="The section shell — a rounded-box ground, a 56px header (an h2 title left, meta right) and an optional footer. `tone` says what a panel is: neutral / primary, the one emphasised card / dashed, its locked variant / deferred, not built yet. Every panel reads at one weight — the header is the same height with a bare title or a select, so the rules of panels side by side line up."
				>
					<div className="grid gap-4 lg:grid-cols-2">
						<PanelCard
							title="Spend breakdown"
							meta={
								<span className="text-xs text-base-content/70">
									Click a bar to see its subcategories
								</span>
							}
							footer={
								<span className="font-mono text-xs text-base-content/70">
									Covers {eur(CATEGORY_SUM)} of {eur(PERIOD_TOTAL)} ·{" "}
									{eur(UNCATEGORISED_CENTS)} uncategorised
								</span>
							}
						>
							<p className="px-4 py-4 text-base text-base-content/70">
								Body content goes here.
							</p>
						</PanelCard>
						<PanelCard
							tone="primary"
							title="Emphasised panel"
							meta={
								<span className="text-xs text-base-content/70">
									tone="primary"
								</span>
							}
						>
							<p className="px-4 py-4 text-base text-base-content/80">
								The page's single tinted, primary-bordered element.
							</p>
						</PanelCard>
						<PanelCard
							tone="dashed"
							title="Locked panel"
							meta={<Badge tone="neutral">Needs 3 months</Badge>}
						>
							<p className="px-4 py-4 text-base text-base-content/70">
								Locked until there is enough history.
							</p>
						</PanelCard>
						<PanelCard
							tone="deferred"
							title={
								<span className="font-mono">Under the hood · coverage</span>
							}
							meta={<Badge tone="warning">Not built yet</Badge>}
						>
							<p className="px-4 py-4 text-base text-base-content/70">
								Specified so the page is laid out around it.
							</p>
						</PanelCard>
					</div>
				</Block>

				<Block
					title="MetricBar"
					note="The one bar style page-wide: an 8px fully-rounded track with a single fill. primary = spend, neutral = a descriptive ratio, muted = the grouped chain row."
				>
					<div className="flex max-w-md flex-col gap-4 rounded-box border border-hairline bg-base-100 p-5">
						<MetricBar fraction={0.82} />
						<MetricBar fraction={0.55} tone="neutral" />
						<MetricBar fraction={0.13} tone="muted" />
					</div>
				</Block>

				<Block
					title="MonthlySpendingPanel"
					note="The replacement for By month. The selected period against its equivalent span — same number of days, same completion status, never a part-month against a whole one — as two columns with a scale down the left and their exact figures printed above. A subtitle says how they were matched; the running column is hatched as well as coloured, and this month's label reads “Sept to date” on a phone and “1-18 Sept” from a 448px panel; a year-long pair reads “2025” and “2026”, or “Previous 12 months” and “Last 12 months” when it crosses a year end; a strip gives the difference, its basis, the receipts each side rests on and the comparison's exact dates, plus the monthly average once three months have closed (nothing before). Below sm the header carries the difference instead and the strip is down to the state. All time and a comparison with no receipts draw the period alone and say why. Last 6 months draws one column per calendar month instead, oldest first: the running month hatched and labelled “to date”, an empty month kept as a labelled slot with no figure, the exact figure and receipt count in a tooltip on hover or focus (Escape hides it), and whole-euro figures printed from a 448px panel; its strip says the month is in progress and gives the average. Each case is fixed to 18 September 2026, except where its name gives another day or first receipt, at 343px, 486px and 630px."
				>
					<div className="flex flex-col gap-8">
						{[
							...COMPARISON_CASES.map(({ name, comparison }) => ({
								name,
								spending: comparison,
							})),
							...MONTHS_CASES,
						].map(({ name, spending }) => (
							<div key={name} className="flex flex-col gap-3">
								<h3 className="font-mono text-base-content/70 text-xs">
									{name}
								</h3>
								<div className="flex flex-wrap items-start gap-5">
									{[343, 486, 630].map((width) => (
										<div
											key={width}
											className="w-full"
											style={{ maxWidth: width }}
										>
											<MonthlySpendingPanel spending={spending} />
										</div>
									))}
								</div>
							</div>
						))}
					</div>
				</Block>

				<Block
					title="StoreList"
					note="Where you shopped. A ranked, hairline-divided list rank, name, the bar directly under the name, then the figures. On a phone the figures are one muted line under the bar; from sm amount and share move to the right of the name (as in By category) and the line keeps visits · avg. A long name truncates against the amount, and the bar always spans the row. The grouped Independent / other tail is dimmed and italic, unranked, with a muted bar. Past three stores, a footer toggles the rest. A lone sub-threshold independent keeps its own name and still gets a rank; an independents-only period has no chains at all, so every row is ranked; and when no independent reaches the tail threshold either, the whole period folds into one unranked grouped row."
				>
					<div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-4">
						<PanelCard title="Where you shopped">
							<StoreList rows={STORES} period={DEMO_PERIOD} />
						</PanelCard>
						<PanelCard title="Where you shopped — lone independent">
							<StoreList rows={STORES_LONE_INDEPENDENT} period={DEMO_PERIOD} />
						</PanelCard>
						<PanelCard title="Where you shopped — independents only">
							<StoreList rows={STORES_INDEPENDENTS_ONLY} period={DEMO_PERIOD} />
						</PanelCard>
						<PanelCard title="Where you shopped — all grouped">
							<StoreList rows={STORES_ALL_GROUPED} period={DEMO_PERIOD} />
						</PanelCard>
					</div>
				</Block>

				<Block
					title="Page states"
					note="The empty state replaces the whole dashboard when the user has never saved a receipt."
				>
					{/* The empty state fills the viewport by design; cap it here so
					    the gallery stays scannable. */}
					<div className="max-h-128 overflow-y-auto rounded-box border border-hairline bg-base-100">
						<DashboardEmptyState />
					</div>
				</Block>

				<Block
					title="SubcategoryList"
					note="By subcategory. Ranked rows — swatch, name, its category as a tag, a max-relative bar, amount and share of the whole period — each expanding in place into the products behind it. Bars are max-relative on purpose: with sixty subcategories in a period the biggest is a tenth of it, so share-relative bars would all be stubs; the printed percentage carries the share. Every row preloads its products on mount and opens independently, so several can be open at once with no wait. The last row's category is off the current vocabulary: it keeps its stored name and the uncategorised swatch."
				>
					<SubcategoryPanelDemo />
				</Block>

				<Block
					title="ThemeMenu / UserMenu"
					note="The nav's two menus, both a daisyUI dropdown in its Popover API variant — no custom open/close logic. Click the trigger to open; outside-click, Escape and one-menu-at-a-time all come from the browser. ThemeMenu posts to /resources/theme, so its selection here writes the real cookie."
				>
					<div className="flex items-center gap-3 rounded-box border border-hairline bg-base-100 px-4 py-3">
						<ThemeMenu />
						<span className="h-4 w-px bg-hairline" aria-hidden="true" />
						<UserMenu
							name="Jane Doe"
							email="jane@example.com"
							quota={{ remaining: 47, limit: 50 }}
						/>
					</div>
				</Block>
			</div>
		</div>
	);
}
