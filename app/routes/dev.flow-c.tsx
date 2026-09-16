import { type ReactNode, useState } from "react";
import { ByMonthPanel } from "~/components/dashboard/by-month-panel";
import {
	CategoryColumns,
	CategoryRankedList,
} from "~/components/dashboard/category-columns";
import { CategoryFilterMenu } from "~/components/dashboard/category-filter-menu";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { DateRangePicker } from "~/components/dashboard/date-range/date-range-picker";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { PanelCard, PanelEmpty } from "~/components/dashboard/panel-card";
import { SpendingHeader } from "~/components/dashboard/spending-header";
import { StoreTable } from "~/components/dashboard/store-table";
import { SubcategoryList } from "~/components/dashboard/subcategory-list";
import { SubcategoryImage } from "~/components/subcategory-image";
import { ThemeMenu } from "~/components/theme-menu";
import { UserMenu } from "~/components/user-menu";
import {
	buildCategoryBreakdown,
	type CategoryBreakdown,
	type CategorySpendInput,
} from "~/lib/category-breakdown";
import { getTrailingMonthsRange, toDateParam } from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";
import {
	buildMonthlyTrend,
	type MonthlySpendRow,
	type MonthlyTrend,
} from "~/lib/monthly-trend";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	type CategoryId,
	SUBCATEGORIES_BY_CATEGORY,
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
	["Produce", 98_620, 3],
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

// By category runs through the real builder, one dataset per name tier: twelve
// columns (names only in a wide panel), eight (the middle tier — its remainder
// outspends Snacks and still comes last), four (names always), and a period
// whose receipts have no itemised lines at all.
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
		<PanelCard title="By category">
			<div className="px-5 py-5">
				<CategoryColumns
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

/** The phone-width ranked list, with its own click-to-filter state. */
function CategoryRankedPreview({
	breakdown,
}: {
	breakdown: CategoryBreakdown;
}) {
	const [categoryId, setCategoryId] = useState("");
	return (
		<PanelCard title="By category">
			<div className="px-5 py-5">
				<CategoryRankedList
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

// "By month" runs its seed through the real builder, pinned to a fixed "today"
// so the gallery renders the same frames whenever it is opened: 18 September
// 2026, that month still in progress.
const MONTH_NOW = new Date(2026, 8, 18);

/** A month's spend by calendar month, January first. */
const MONTH_VALUES = [
	26_125, 24_390, 30_535, 28_870, 33_140, 34_255, 31_805, 35_520, 32_480,
	28_540, 31_215, 39_860,
];

/** Seed rows for every month `from`–`to` (inclusive), less the keys in `skip`. */
function monthRows(
	from: [year: number, month: number],
	to: [year: number, month: number],
	skip: readonly string[] = [],
): MonthlySpendRow[] {
	const rows: MonthlySpendRow[] = [];
	for (let i = from[0] * 12 + from[1] - 1; i <= to[0] * 12 + to[1] - 1; i++) {
		const monthKey = toDateParam(new Date(Math.floor(i / 12), i % 12, 1)).slice(
			0,
			7,
		);
		if (skip.includes(monthKey)) continue;
		rows.push({
			monthKey,
			// The month in progress is only part-way through its receipts.
			totalCents: monthKey === "2026-09" ? 14_760 : MONTH_VALUES[i % 12],
			receiptCount: 3,
		});
	}
	return rows;
}

/** Whole calendar months, 1-based, as the period picker resolves them. */
const wholeMonths = (
	from: [year: number, month: number],
	to: [year: number, month: number],
) => ({
	from: new Date(from[0], from[1] - 1, 1),
	to: new Date(to[0], to[1], 0, 23, 59, 59, 999),
});

const SINCE_NOV_2024 = new Date(2024, 10, 2);
const THIS_MONTH = { from: new Date(2026, 8, 1), to: MONTH_NOW };

/** Two years of history, the page set to the last three months. */
const yearTrend = buildMonthlyTrend(
	monthRows([2024, 11], [2026, 9]),
	getTrailingMonthsRange(MONTH_NOW, 3, ""),
	SINCE_NOV_2024,
	MONTH_NOW,
);

/** A custom January 2026 for a user whose first receipt is from August 2026. */
const emptyPeriodTrend = buildMonthlyTrend(
	monthRows([2026, 8], [2026, 9]),
	wholeMonths([2026, 1], [2026, 1]),
	new Date(2026, 7, 3),
	MONTH_NOW,
);

/** One of each kind of window the panel draws. */
const TREND_CASES: { name: string; trend: MonthlyTrend }[] = [
	{
		name: "This month — a year of columns, a quiet March–April folded (initials in a plot under 32rem)",
		trend: buildMonthlyTrend(
			monthRows([2024, 11], [2026, 9], ["2026-03", "2026-04"]),
			THIS_MONTH,
			SINCE_NOV_2024,
			MONTH_NOW,
		),
	},
	{
		name: "Last month — the window ends in August; one quiet month stays a zero column",
		trend: buildMonthlyTrend(
			monthRows([2024, 11], [2026, 9], ["2026-02"]),
			wholeMonths([2026, 8], [2026, 8]),
			SINCE_NOV_2024,
			MONTH_NOW,
		),
	},
	{
		name: "Custom Mar–May 2024 — from the first receipt, in January 2024",
		trend: buildMonthlyTrend(
			monthRows([2024, 1], [2026, 9]),
			wholeMonths([2024, 3], [2024, 5]),
			new Date(2024, 0, 20),
			MONTH_NOW,
		),
	},
	{
		name: "Jan 2025 – Aug 2026 — twenty months, labels thinned, a winter folded, no band",
		trend: buildMonthlyTrend(
			monthRows([2024, 11], [2026, 9], ["2025-11", "2025-12", "2026-01"]),
			wholeMonths([2025, 1], [2026, 8]),
			SINCE_NOV_2024,
			MONTH_NOW,
		),
	},
	{
		name: "All time since Sep 2023 — by quarter, a quiet 2024 folded",
		trend: buildMonthlyTrend(
			monthRows(
				[2023, 9],
				[2026, 9],
				Array.from(
					{ length: 12 },
					(_, m) => `2024-${String(m + 1).padStart(2, "0")}`,
				),
			),
			{ from: new Date(2023, 8, 3), to: MONTH_NOW },
			new Date(2023, 8, 3),
			MONTH_NOW,
		),
	},
	{
		name: "A new user — first receipt in August, the page on this month",
		trend: buildMonthlyTrend(
			monthRows([2026, 8], [2026, 9]),
			THIS_MONTH,
			new Date(2026, 7, 3),
			MONTH_NOW,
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
		totalCents: 121_140,
		receiptCount: 31,
	},
	{
		storeName: "CONTINENTE BOM DIA BENFICA",
		totalCents: 80_756,
		receiptCount: 21,
	},
	{
		storeName: "PINGO DOCE - LOJA 0421",
		totalCents: 131_331,
		receiptCount: 34,
	},
	{
		storeName: "Lidl Alvalade",
		totalCents: 85_267,
		receiptCount: 22,
	},
	{
		storeName: "Auchan de Alfragide",
		totalCents: 45_574,
		receiptCount: 13,
	},
	{
		storeName: "FRUTARIA CENTRAL",
		totalCents: 8_420,
		receiptCount: 2,
	},
	{
		storeName: "TALHO DO BAIRRO",
		totalCents: 6_910,
		receiptCount: 2,
	},
	{
		storeName: "MERCEARIA SÃO BENTO",
		totalCents: 5_240,
		receiptCount: 1,
	},
	{
		storeName: "PADARIA PORTUGUESA SALDANHA",
		totalCents: 3_180,
		receiptCount: 1,
	},
	{
		storeName: "FEIRA DE CARCAVELOS",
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
			totalCents: 131_331,
			receiptCount: 34,
		},
		{ storeName: "FRUTARIA CENTRAL", totalCents: 8_420, receiptCount: 2 },
	]),
);

// No recognised chain at all: each independent is above the tail threshold on
// its own, so every row is named and ranked.
const STORES_INDEPENDENTS_ONLY = buildStoreTableRows(
	buildChainBreakdown([
		{ storeName: "FRUTARIA CENTRAL", totalCents: 8_420, receiptCount: 2 },
		{ storeName: "TALHO DO BAIRRO", totalCents: 6_910, receiptCount: 2 },
		{ storeName: "MERCEARIA SÃO BENTO", totalCents: 5_240, receiptCount: 1 },
	]),
);

// The opposite extreme: no recognised chain, and no single independent
// reaches the tail threshold either, so the whole period folds into one
// unranked grouped row.
const STORES_ALL_GROUPED = buildStoreTableRows(
	buildChainBreakdown(
		Array.from({ length: 25 }, (_, i) => ({
			storeName: `Corner shop ${i + 1}`,
			totalCents: 100 + i,
			receiptCount: 1,
		})),
	),
);

// Subcategory cents run through the real builder, so the gallery shows the
// route's own ranking, tie-break and share arithmetic. `HOUSEHOLD` is off the
// current vocabulary on purpose: it keeps its stored name and loses its glyph.
const SUBCATEGORY_SEED: [string, string, string, number][] = [
	["PRODUCE", "Produce", "Fresh Fruit", 11_240],
	["DAIRY", "Dairy & Refrigerated", "Cheese", 7_160],
	["SNACKS", "Snacks & Confectionery", "Chocolate, Candy & Sweets", 5_830],
	["MEAT_SEAFOOD", "Meat & Seafood", "Fresh Poultry", 5_490],
	["MEAT_SEAFOOD", "Meat & Seafood", "Fresh & Chilled Seafood", 4_820],
	["BAKERY", "Bakery", "Breads, Rolls & Baguettes", 4_110],
	["BEVERAGES", "Beverages", "Coffee, Tea & Infusions", 3_380],
	["PRODUCE", "Produce", "Fresh Vegetables", 3_050],
	["PANTRY", "Pantry", "Condiments, Sauces, Dressings & Oils", 2_140],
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
			title="By subcategory"
			meta={
				<CategoryFilterMenu
					categories={SUBCATEGORIES.categories}
					activeId={categoryId}
					onChange={setCategoryId}
				/>
			}
		>
			<div className="py-2">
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
			onApplyPreset={() => undefined}
			onApplyCustom={() => undefined}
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
						note="The dashboard's sticky header, with the period's total between the title and the picker. It is By category's total, so it equals the sum of the columns. From md it carries a receipts · items caption; from sm to md it is the figure alone; below sm it takes a row of its own under the title and picker. The second copy is mid-reload — the total dims with the panels — and carries a custom range's label, the longest the picker shows: on a phone it no longer fits beside the title, so the picker takes its own row, still right-aligned. Each copy sits in a pt-4 so its -mx-4 -mt-4 breaks out exactly as it does from the app layout's p-4. The picker here is inert."
					>
						<div className="flex flex-col gap-5">
							<div className="pt-4">
								<SpendingHeader
									totalCents={PERIOD_TOTAL}
									caption="128 receipts · 641 items"
									isReloading={false}
									picker={<GalleryPicker />}
								/>
							</div>
							<div className="pt-4">
								<SpendingHeader
									totalCents={PERIOD_TOTAL}
									caption="128 receipts · 641 items"
									isReloading
									picker={<GalleryPicker label="Mar 1, 2024 – May 31, 2024" />}
								/>
							</div>
						</div>
					</Block>

					<Block
						title="Dashboard grid"
						note="The route's composition on the gallery seed: a 2×2 from lg (By category | By subcategory, then By store | By month), stacked in that order below it. Rows stretch, so side-by-side panels are one height; every header is 56px, so their rules align; every body is inset px-5, so a title and its content start at one x."
					>
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							<CategoryPanel breakdown={FULL_CATEGORIES} />
							<SubcategoryPanelDemo />
							<PanelCard title="By store">
								<div className="px-5 py-3">
									<StoreTable rows={STORES} period={DEMO_PERIOD} />
								</div>
							</PanelCard>
							<ByMonthPanel trend={yearTrend} />
						</div>
					</Block>

					<Block
						title="Dashboard grid — empty period"
						note="A period with no receipts in it, like a custom January 2026 for an account whose first receipt is from August 2026 — the case on production. Every panel keeps its title, drops its meta and renders PanelEmpty, so the four frames are one size. By month runs back from the period's end, so for an empty period after the first receipt it would still have a body; this one ends before any receipt, so it is empty too."
					>
						<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
							<PanelCard title="By category">
								<PanelEmpty>No spend in this period to break down.</PanelEmpty>
							</PanelCard>
							<PanelCard title="By subcategory">
								<PanelEmpty>
									No categorised lines in this period to rank.
								</PanelEmpty>
							</PanelCard>
							<PanelCard title="By store">
								<PanelEmpty>No receipts in this period to group.</PanelEmpty>
							</PanelCard>
							<ByMonthPanel trend={emptyPeriodTrend} />
						</div>
					</Block>
					<Block
						title="CategoryColumns"
						note="By category: one column per category ranked by spend, the uncategorised remainder always last and hatched rather than filled. Share over each bar, permanently, joined above by the amount on its own line where the columns have room for both — always up to four, from 27rem for five or six, from 42rem for seven to nine, from 53rem for ten to twelve, from 57rem for thirteen — and the category glyph under it, with a short name where the columns have room for that too. Hover or tab to a column for its full name; click a real category to filter By subcategory to it, click again to clear. Widths: a half panel at 1024px (486px), a half panel at the 1280px cap (630px), and full width. Below sm the route swaps the chart for the ranked list at the end. Shown on base-100, the ground the palette is validated against."
					>
						<div className="flex flex-col gap-8">
							{CATEGORY_DATASETS.map(({ name, breakdown }) => (
								<div key={name} className="flex flex-col gap-3">
									<h3 className="font-mono text-base-content/70 text-xs">
										{name}
									</h3>
									<div className="flex flex-wrap items-start gap-5">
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
							<div className="flex flex-col gap-3">
								<h3 className="font-mono text-base-content/70 text-xs">
									Below sm — the ranked list, at a 375px phone's panel width
								</h3>
								<div className="flex flex-wrap items-start gap-5">
									{CATEGORY_DATASETS.map(({ name, breakdown }) => (
										<div key={name} className="w-full max-w-[343px]">
											<CategoryRankedPreview breakdown={breakdown} />
										</div>
									))}
								</div>
							</div>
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
							<p className="px-5 py-4 text-base text-base-content/70">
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
							<p className="px-5 py-4 text-base text-base-content/80">
								The page's single tinted, primary-bordered element.
							</p>
						</PanelCard>
						<PanelCard
							tone="dashed"
							title="Locked panel"
							meta={
								<span className="badge badge-neutral badge-soft badge-sm">
									Needs 3 months
								</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/70">
								Locked until there is enough history.
							</p>
						</PanelCard>
						<PanelCard
							tone="deferred"
							title={
								<span className="font-mono">Under the hood · coverage</span>
							}
							meta={
								<span className="badge badge-warning badge-soft badge-sm">
									Not built yet
								</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/70">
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
					title="ByMonthPanel"
					note="By month, over the months up to the selected period's end: at least twelve, as many as the period spans, never before the first receipt, and by quarter past two years. The period is the shaded band under its bracket — none when it would shade every column. Two or more months with no receipts fold into one narrow slot with a break mark on the baseline; a single one stays a zero column, and the month in progress never folds. One colour; the in-progress month or quarter is hatched. Hover or tab to a slot for its figure or its span. The bottom-right corner prints the average of the complete months (or quarters) since the first receipt, empty ones included, with a “(excl. Sep)” qualifier on the same line when the last one is still open. Past twelve columns the labels thin to every other month — Jan / Apr / Jul / Oct below sm — and a fold goes unlabelled. Each case is fixed to 18 September 2026 and shown as a half panel at 1024px (486px) and at 1280px (630px)."
				>
					<div className="flex flex-col gap-8">
						{TREND_CASES.map(({ name, trend }) => (
							<div key={name} className="flex flex-col gap-3">
								<h3 className="font-mono text-base-content/70 text-xs">
									{name}
								</h3>
								<div className="flex flex-wrap items-start gap-5">
									<div className="w-full max-w-[486px]">
										<ByMonthPanel trend={trend} />
									</div>
									<div className="w-full max-w-[630px]">
										<ByMonthPanel trend={trend} />
									</div>
								</div>
							</div>
						))}
					</div>
				</Block>

				<Block
					title="StoreTable"
					note="By store. A table, not a bar list: the rank and the figures side by side are the point, and a bar list only has room for one figure a row. Spent sits in a tinted pill — the figure the row ranks by. The grouped Independent / other tail is dimmed and italic, unranked, with a muted bar and an untinted pill. The bar shows while the panel is page-wide (sm to lg) and again from xl, where a half-width panel has room for it; Share drops below sm. A lone sub-threshold independent keeps its own name and still gets a rank; an independents-only period has no chains at all, so every row is ranked; and when no independent reaches the tail threshold either, the whole period folds into one unranked grouped row."
				>
					<div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-4">
						<PanelCard title="By store">
							<div className="px-5 py-3">
								<StoreTable rows={STORES} period={DEMO_PERIOD} />
							</div>
						</PanelCard>
						<PanelCard title="By store — lone independent">
							<div className="px-5 py-3">
								<StoreTable
									rows={STORES_LONE_INDEPENDENT}
									period={DEMO_PERIOD}
								/>
							</div>
						</PanelCard>
						<PanelCard title="By store — independents only">
							<div className="px-5 py-3">
								<StoreTable
									rows={STORES_INDEPENDENTS_ONLY}
									period={DEMO_PERIOD}
								/>
							</div>
						</PanelCard>
						<PanelCard title="By store — all grouped">
							<div className="px-5 py-3">
								<StoreTable rows={STORES_ALL_GROUPED} period={DEMO_PERIOD} />
							</div>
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
					title="SubcategoryImage"
					note="One decorative OpenMoji colour SVG per canonical subcategory (app/lib/subcategory-emoji.ts, ~20px, empty alt). The row text carries the meaning; a subcategory with no mapped glyph falls back to its category's, then to nothing. Consumed by the By subcategory panel and its expanded item lists."
				>
					<PanelCard title="By subcategory glyph">
						<div className="flex flex-col gap-5 px-5 py-5">
							{CATEGORY_IDS.map((id: CategoryId) => (
								<div key={id} className="flex flex-col gap-2">
									<h3 className="font-mono text-xs uppercase tracking-widest text-base-content/70">
										{CATEGORY_DISPLAY_NAMES[id]}
									</h3>
									<ul className="flex flex-wrap gap-x-4 gap-y-1.5">
										{SUBCATEGORIES_BY_CATEGORY[id].map((name) => (
											<li
												key={name}
												className="flex items-center gap-1.5 text-sm text-base-content/80"
											>
												<SubcategoryImage subcategory={name} categoryId={id} />
												{name}
											</li>
										))}
									</ul>
								</div>
							))}
							<div className="flex flex-col gap-2">
								<h3 className="font-mono text-xs uppercase tracking-widest text-base-content/70">
									Fallbacks
								</h3>
								<ul className="flex flex-wrap gap-x-4 gap-y-1.5">
									<li className="flex items-center gap-1.5 text-sm text-base-content/80">
										<SubcategoryImage
											subcategory="Artisanal Kimchi"
											categoryId="PANTRY"
										/>
										off-vocabulary proposal → category glyph
									</li>
									<li className="flex items-center gap-1.5 text-sm text-base-content/80">
										<SubcategoryImage subcategory="Artisanal Kimchi" />
										no glyph, no category → renders nothing
									</li>
								</ul>
							</div>
						</div>
					</PanelCard>
				</Block>
				<Block
					title="SubcategoryList"
					note="By subcategory. Ranked rows — glyph, name, its category as a tag, a max-relative bar, amount and share of the whole period — each expanding in place into the products behind it. Bars are max-relative on purpose: with sixty subcategories in a period the biggest is a tenth of it, so share-relative bars would all be stubs; the printed percentage carries the share. Every row preloads its products on mount and opens independently, so several can be open at once with no wait. The last row's category is off the current vocabulary: it keeps its stored name and shows no glyph."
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
