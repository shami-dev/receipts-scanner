import { type ReactNode, useState } from "react";
import { CategoryFilterMenu } from "~/components/dashboard/category-filter-menu";
import {
	DashboardFrame,
	ListColumns,
} from "~/components/dashboard/dashboard-frame";
import {
	DashboardEmptyState,
	FirstReceiptSlip,
} from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { MonthlySpendingSection } from "~/components/dashboard/monthly-spending";
import { PanelCard } from "~/components/dashboard/panel-card";
import { SpendingSlip } from "~/components/dashboard/spending-slip";
import { StoreList } from "~/components/dashboard/store-list";
import { SubcategoryList } from "~/components/dashboard/subcategory-list";
import {
	PriceHistoryPanel,
	PricePanelSkeleton,
} from "~/components/prices/price-history-panel";
import { ThemeMenu } from "~/components/theme-menu";
import { Badge } from "~/components/ui/badge";
import { ListEmpty, ListSection } from "~/components/ui/list-section";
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
	type MonthlyColumns,
	type MonthlySpending,
	type MonthlySpendRow,
	resolveComparisonPlan,
} from "~/lib/period-comparison";
import type { PricePanel } from "~/lib/price-history-cards";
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

// The slip's categories run through the real builder, at a few row counts: twelve (the
// taxonomy ceiling), seven (its remainder outspends Snacks and still comes
// last), four, and a period whose receipts have no itemised lines at all.
const FULL_CATEGORIES = buildCategoryBreakdown(
	categoryRows(CATEGORY_IDS),
	PERIOD_TOTAL,
);
const CATEGORY_DATASETS: {
	name: string;
	breakdown: CategoryBreakdown;
	paidCents?: number;
}[] = [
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
	{
		name: "Items come to more than was paid — a discount off the whole receipt",
		breakdown: buildCategoryBreakdown(
			categoryRows(["PRODUCE", "MEAT_SEAFOOD"]),
			150_000,
		),
		paidCents: 150_000,
	},
];
const EMPTY_CATEGORIES = buildCategoryBreakdown([], 0);

/** The slip with its own filter state, as the route holds it. */
function SlipDemo({
	spending,
	breakdown = FULL_CATEGORIES,
	paidCents = breakdown.totalCents,
	datesText = "1–18 Sept 2026",
	receiptCount = 3,
}: {
	spending: MonthlySpending | null;
	breakdown?: CategoryBreakdown;
	paidCents?: number;
	datesText?: string;
	receiptCount?: number;
}) {
	const [categoryId, setCategoryId] = useState("");
	return (
		<SpendingSlip
			label="September spending"
			totalCents={paidCents}
			receiptCount={receiptCount}
			itemCount={receiptCount * 6}
			datesText={datesText}
			spending={spending}
			categories={breakdown.bars}
			activeCategoryId={categoryId}
			onCategoryClick={(id) =>
				setCategoryId((current) => (current === id ? "" : id))
			}
		/>
	);
}

/** The slips' tinted ground, one copy per width it is drawn at. */
function SlipWidths({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-start gap-5">
			{[288, 343, 432].map((width) => (
				<div
					key={width}
					className="bg-slip-ground py-6"
					style={{ width: width + 32, paddingInline: 16 }}
				>
					{children}
				</div>
			))}
		</div>
	);
}

// The comparison runs its seed through the real resolver and builder,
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
): MonthlySpending {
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
		firstReceiptDate: FIRST_RECEIPT,
		now,
	});
	if (!built) throw new Error("gallery comparison case has no receipts");
	return built;
}

const THIS_MONTH = { from: new Date(2026, 8, 1), to: MONTH_NOW };

/** One of each state the slip draws under its total. */
const COMPARISON_CASES: { name: string; comparison: MonthlySpending }[] = [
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
		name: "Last month — both complete, so labelled by month",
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
		name: "Last 3 months — two completed months, no average yet",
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
		name: "Last 12 months in September — each side crosses a year end, so the bars are named and the dates sit under the total",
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
		name: "All time — no comparison, how far back it goes instead",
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
	{
		name: "This month on 31 October — September has no 31st, so there are no same dates",
		comparison: comparisonCase(
			"current-month",
			{ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) },
			{ cents: 5_627, receipts: 3 },
			null,
			[],
			new Date(2026, 9, 31),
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
): MonthlyColumns {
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
const MONTHS_CASES: { name: string; spending: MonthlyColumns }[] = [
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
		name: "Last 6 months — on 30 Sept nothing is in progress: no hatch, and the note is down to the average",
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
 * "Top subcategories" with its filter. Passes `SUBCATEGORY_ITEMS` as every
 * row's `preloadedItems`, standing in for the dashboard loader's SSR preload.
 */
function SubcategoriesDemo() {
	const [categoryId, setCategoryId] = useState("");
	const rows =
		categoryId === ""
			? SUBCATEGORIES.rows
			: SUBCATEGORIES.rows.filter((row) => row.categoryId === categoryId);

	return (
		<ListSection
			title="Top subcategories"
			meta={
				<CategoryFilterMenu
					categories={SUBCATEGORIES.categories}
					activeId={categoryId}
					onChange={setCategoryId}
				/>
			}
		>
			<SubcategoryList
				rows={rows}
				cap={5}
				period={DEMO_PERIOD}
				fromIso=""
				toIso=""
				preloadedItems={SUBCATEGORY_ITEMS}
			/>
		</ListSection>
	);
}

/** One row of each kind: changed, a pack range, one price, only ever an offer, unchanged. */
const PRICES: PricePanel = {
	storeName: null,
	firstMonthText: null,
	monthCount: 6,
	rows: [
		{
			productId: "coffee",
			title: "Ground coffee",
			unitText: null,
			printedName: null,
			storeName: "LARKMOOR MARKET",
			first: { priceText: "€3.99", monthText: "Apr" },
			latestText: "€4.89",
			kind: "price",
			change: { direction: "up", text: "23%" },
			sentence: "Up 23% at LARKMOOR MARKET since April, from €3.99.",
			points: [
				{ monthIndex: 0, yFraction: 0.1 },
				{ monthIndex: 3, yFraction: 0.4 },
				{ monthIndex: 5, yFraction: 1 },
			],
			joined: true,
		},
		{
			productId: "oil",
			title: "Olive oil",
			unitText: null,
			printedName: "AZEITE VIRGEM EXTRA 75CL",
			storeName: "PENNYWREN",
			first: { priceText: "€8.99", monthText: "May" },
			latestText: "€7.29",
			kind: "price",
			change: { direction: "down", text: "19%" },
			sentence: "Down 19% at PENNYWREN since May, from €8.99.",
			points: [
				{ monthIndex: 1, yFraction: 1 },
				{ monthIndex: 4, yFraction: 0 },
			],
			joined: true,
		},
		{
			productId: "chicken",
			title: "Chicken breast",
			unitText: "per pack",
			printedName: null,
			storeName: "LARKMOOR MARKET",
			first: null,
			latestText: "€2.94–€3.61",
			kind: "pack",
			change: null,
			sentence:
				"3 packs at LARKMOOR MARKET since April. The receipts don't include the weight, so a higher price may just be a bigger pack.",
			points: [
				{ monthIndex: 0, yFraction: 1 },
				{ monthIndex: 2, yFraction: 0 },
				{ monthIndex: 2, yFraction: 0.3 },
			],
			joined: false,
		},
		{
			productId: "kefir",
			title: "Kefir",
			unitText: null,
			printedName: null,
			storeName: "PENNYWREN",
			first: null,
			latestText: "€1.29",
			kind: "price",
			change: null,
			sentence:
				"Latest price at PENNYWREN, in June. Only one month at the regular price so far, so no change yet.",
			points: [{ monthIndex: 2, yFraction: 0.5 }],
			joined: true,
		},
		{
			productId: "wine",
			title: "Red wine",
			unitText: null,
			printedName: null,
			storeName: "PENNYWREN",
			first: null,
			latestText: "€3.49",
			kind: "offer",
			change: null,
			sentence:
				"Offer price at PENNYWREN, in July. No regular price yet to compare with.",
			points: [{ monthIndex: 3, yFraction: 0.5 }],
			joined: true,
		},
		{
			productId: "milk",
			title: "Whole milk",
			unitText: "per l",
			printedName: null,
			storeName: "LARKMOOR MARKET",
			first: { priceText: "€0.95", monthText: "Apr" },
			latestText: "€0.95",
			kind: "price",
			change: { direction: "same", text: "0%" },
			sentence: "Same price at LARKMOOR MARKET since April.",
			points: [
				{ monthIndex: 0, yFraction: 0.5 },
				{ monthIndex: 5, yFraction: 0.5 },
			],
			joined: true,
		},
	],
};

/** The period picker's face — the gallery has no route for it to navigate. */
function GalleryPicker({ label = "This month" }: { label?: string }) {
	return (
		<DateRangePicker
			titleRow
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

/** One named case of a block. */
function Case({ name, children }: { name: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-3">
			<h3 className="font-mono text-base-content/70 text-xs">{name}</h3>
			{children}
		</div>
	);
}

/** A phone's column, the widest it gets at 1024px, and the desktop one. */
function Widths({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-start gap-10">
			{[343, 512, 688].map((width) => (
				<div key={width} className="w-full" style={{ maxWidth: width }}>
					{children}
				</div>
			))}
		</div>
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

			{/* Full width, like the route, inside the layout's own inset that
			 * `DashboardFrame` breaks out of. */}
			<div className="border-hairline border-b bg-base-100 px-3 pt-4 sm:px-4">
				<DashboardFrame
					title="September spending"
					picker={<GalleryPicker />}
					slip={<SlipDemo spending={COMPARISON_CASES[0].comparison} />}
				>
					<ListColumns>
						<SubcategoriesDemo />
						<ListSection title="Where you shopped">
							<StoreList rows={STORES} period={DEMO_PERIOD} />
						</ListSection>
					</ListColumns>
					<PriceHistoryPanel panel={PRICES} />
				</DashboardFrame>
			</div>

			<div className="border-hairline border-b bg-base-100 px-3 pt-4 sm:px-4">
				<DashboardFrame
					title="Spending"
					picker={<GalleryPicker label="20 Aug 2024 – 18 Sept 2025" />}
					isReloading
					slip={
						<SlipDemo
							spending={null}
							breakdown={EMPTY_CATEGORIES}
							datesText="20 Aug 2024 – 18 Sept 2025"
							receiptCount={0}
						/>
					}
				>
					<ListColumns>
						<ListSection title="Top subcategories">
							<ListEmpty>No categorised items in this period.</ListEmpty>
						</ListSection>
						<ListSection title="Where you shopped">
							<ListEmpty>No receipts in this period.</ListEmpty>
						</ListSection>
					</ListColumns>
					<PricePanelSkeleton />
				</DashboardFrame>
			</div>

			<div className="mx-auto flex max-w-7xl flex-col gap-12 bg-base-100 px-6 py-10">
				<Block
					title="SpendingSlip"
					note="The page's answer as one receipt: the total, what it rests on, the difference from the equivalent period with a bar each, the categories, and a barcode striped in their shares. Hover, focus or tap the comparison for its receipt counts and exact dates. Labels sit beside their bars, or over them once one is longer than 12 characters. With nothing to compare with, one line says why. The dates print under the total only where nothing else on the slip gives them. Each case is fixed to 18 September 2026, except where its name gives another day, at 288px (a 320px phone), 343px and 432px."
				>
					<div className="flex flex-col gap-8">
						{COMPARISON_CASES.map(({ name, comparison }) => (
							<Case key={name} name={name}>
								<SlipWidths>
									<SlipDemo
										spending={comparison}
										breakdown={CATEGORY_DATASETS[2].breakdown}
									/>
								</SlipWidths>
							</Case>
						))}
					</div>
				</Block>

				<Block
					title="SpendingSlip — categories"
					note="One row per category ranked by spend, the uncategorised remainder always last and hatched rather than filled. Click a real category to pick it, click again to clear: its row is washed and semibold, and the other swatches and stripes fade. Last 6 months has no comparison on its slip, which is what these show."
				>
					<div className="flex flex-col gap-8">
						{CATEGORY_DATASETS.map(({ name, breakdown, paidCents }) => (
							<Case key={name} name={name}>
								<SlipWidths>
									<SlipDemo
										spending={MONTHS_CASES[0].spending}
										breakdown={breakdown}
										paidCents={paidCents}
										datesText="1 Apr – 18 Sept 2026"
										receiptCount={128}
									/>
								</SlipWidths>
							</Case>
						))}
					</div>
				</Block>

				<Block
					title="MonthlySpendingSection"
					note="Last 6 months: one column per calendar month, oldest first, the running month hatched and labelled “to date”, an empty month kept as a labelled slot with no figure. The exact figure and receipt count are in a tooltip on hover or focus (Escape hides it), and whole-euro figures print from 448px. At 343px, 512px and 688px."
				>
					<div className="flex flex-col gap-8">
						{MONTHS_CASES.map(({ name, spending }) => (
							<Case key={name} name={name}>
								<Widths>
									<MonthlySpendingSection months={spending} />
								</Widths>
							</Case>
						))}
					</div>
				</Block>

				<Block
					title="PriceHistoryPanel"
					note="One row of each kind: a price that rose and one that fell, packs of varying weight (a range, dots with no line), a single price, one only ever bought on offer, and one that stayed the same. The rows come from two stores and start in different months, so each names its own; the route's rows usually share one, and then the heading and the column header carry it. Three rows under 512px, six in a table from it."
				>
					<Widths>
						<PriceHistoryPanel panel={PRICES} />
					</Widths>
				</Block>

				<Block
					title="StoreList"
					note="Where you shopped, ranked by spend, each row a link to its receipts over a bar as long as its share. The grouped Independent / other tail is muted and italic and links nowhere. Past three stores, a toggle shows the rest."
				>
					<div className="grid grid-cols-1 gap-10 lg:grid-cols-2 xl:grid-cols-3">
						<ListSection title="Lone independent">
							<StoreList rows={STORES_LONE_INDEPENDENT} period={DEMO_PERIOD} />
						</ListSection>
						<ListSection title="Independents only">
							<StoreList rows={STORES_INDEPENDENTS_ONLY} period={DEMO_PERIOD} />
						</ListSection>
						<ListSection title="All grouped">
							<StoreList rows={STORES_ALL_GROUPED} period={DEMO_PERIOD} />
						</ListSection>
					</div>
				</Block>

				<Block
					title="Page states"
					note="No receipts on record at all: /dashboard's blank slip, then the version /receipts shows."
				>
					{/* Both fill the viewport by design; capped here so the gallery
					 * stays scannable. */}
					<div className="max-h-128 overflow-y-auto rounded-box border border-hairline bg-base-100 px-3 pt-4 sm:px-4">
						<FirstReceiptSlip />
					</div>
					<div className="max-h-128 overflow-y-auto rounded-box border border-hairline bg-base-100">
						<DashboardEmptyState />
					</div>
				</Block>
			</div>

			<div className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-10">
				<Block
					title="PanelCard"
					note="/prices' boxed panel — a rounded-box ground, a 56px header (an h2 title left, meta right) and an optional footer. `tone` says what a panel is: neutral / primary, the one emphasised card / dashed, its locked variant / deferred, not built yet. Every panel reads at one weight — the header is the same height with a bare title or a select, so the rules of panels side by side line up."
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
