import type { ReactNode } from "react";
import { BarList, type BarListRow } from "~/components/dashboard/bar-list";
import {
	ColumnChart,
	type ColumnChartColumn,
} from "~/components/dashboard/column-chart";
import { DashboardEmptyState } from "~/components/dashboard/dashboard-states";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { PanelCard } from "~/components/dashboard/panel-card";
import {
	StackedBar,
	StackedBarLegend,
	type StackedSegment,
} from "~/components/dashboard/stacked-bar";
import { StatTile } from "~/components/dashboard/stat-tile";
import { SubcategoryImage } from "~/components/subcategory-image";
import { formatCurrency } from "~/lib/format";
import {
	CATEGORY_DISPLAY_NAMES,
	CATEGORY_IDS,
	type CategoryId,
	SUBCATEGORIES_BY_CATEGORY,
} from "~/lib/receipt-taxonomy";
import {
	buildChainBreakdown,
	chainBreakdownToBarRows,
	type StoreSpendInput,
} from "~/lib/store-chain";

import type { Route } from "./+types/dev.flow-c";

/**
 * A dev-only catalogue of the Flow C (`/dashboard`) primitives, built from the
 * `app/components/dashboard/` set and the canvas's own seed data. There is no
 * component test harness in this repo, so this is the only way to review the
 * visual work before the route is wired.
 *
 * The seed matches `docs/design/flow-c-dashboard.dc.html` at the 12-month
 * period (`k = 1`): 128 receipts, €4 900,40 total. Money is integer cents.
 * `dashboard.tsx` is untouched in this PR — wiring is the follow-up.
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
const UNCATEGORISED = PERIOD_TOTAL - CATEGORY_SUM; // 6_185

const categoryRows: BarListRow[] = CATEGORIES.map(([label, value, subs]) => ({
	id: label,
	label,
	value,
	amount: eur(value),
	meta: `${subs} subcategories`,
}));

const SPLIT: StackedSegment[] = (
	[
		["groceries", "Groceries", 409_605],
		["food-service", "Food service", 21_460],
		["household", "Household", 44_050],
		["other", "Other", 14_925],
	] as [string, string, number][]
).map(([id, label, value]) => ({
	id,
	label,
	value,
	amount: eur(value),
	percent: `${((value / PERIOD_TOTAL) * 100).toFixed(1)}%`,
}));

const MIRROR: BarListRow[] = [
	["Yogurt", "Iogurte Natural 4x125g", 80, 1.5, 3],
	["Milk", "Leite Meio-Gordo 1L", 72, 1.8, 3],
	["Bread", "Pão de Forma Integral", 69, 1.9, 3],
	["Chicken", "Peito de Frango", 62, 2.2, 3],
	["Snacks", "Batata Frita Lisa 150g", 46, 3.0, 4],
	["Fruits", "Banana", 34, 4.3, 6],
].map(([sub, product, share, effective, kinds]) => ({
	id: sub as string,
	label: sub as string,
	value: (share as number) / 100,
	amount: `${share}%`,
	meta: `${share}% ${product} · ${effective} of ${kinds} kinds by spend`,
	tone: "neutral" as const,
}));

const MONTH_LABELS = [
	"Sep",
	"Oct",
	"Nov",
	"Dec",
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
];
const MONTH_VALUES = [
	37_240, 39_815, 42_180, 51_260, 34_925, 36_190, 40_235, 41_870, 39_540,
	38_055, 43_120, 45_610,
];
const MONTH_MAX = Math.max(...MONTH_VALUES);

const monthColumns: ColumnChartColumn[] = MONTH_VALUES.map((value, i) => {
	const isCurrent = i === MONTH_VALUES.length - 1;
	const isMax = value === MONTH_MAX;
	return {
		id: MONTH_LABELS[i],
		label: MONTH_LABELS[i],
		heightFraction: value / MONTH_MAX,
		valueLabel: eur(value),
		emphasis: isCurrent || isMax,
		inProgress: isCurrent,
	};
});

// Store-level cents run through the real folder and the real row formatter, so
// the gallery cannot drift from the route: the branch strings collapse onto
// chains and the five independents below the share threshold group into one
// muted tail row.
const STORE_SPEND: StoreSpendInput[] = [
	{ storeName: "Continente Colombo", totalCents: 121_140, receiptCount: 31 },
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
	{ storeName: "Lidl Alvalade", totalCents: 85_267, receiptCount: 22 },
	{ storeName: "Auchan de Alfragide", totalCents: 45_574, receiptCount: 13 },
	{ storeName: "Frutaria Central", totalCents: 8_420, receiptCount: 2 },
	{ storeName: "Talho do Bairro", totalCents: 6_910, receiptCount: 2 },
	{ storeName: "Mercearia São Bento", totalCents: 5_240, receiptCount: 1 },
	{
		storeName: "Padaria Portuguesa Saldanha",
		totalCents: 3_180,
		receiptCount: 1,
	},
	{ storeName: "Feira de Carcavelos", totalCents: 2_222, receiptCount: 1 },
];
const CHAINS = chainBreakdownToBarRows(buildChainBreakdown(STORE_SPEND), eur);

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
		<div className="min-h-screen bg-base-200 text-base-content">
			<div className="sticky top-0 z-30 border-base-300 border-b bg-base-100">
				<div className="mx-auto flex max-w-7xl flex-col px-6 py-3 leading-tight">
					<span className="font-semibold text-sm">
						Flow C — Dashboard primitives
					</span>
					<span className="font-mono text-xs text-base-content/70">
						dev catalogue · not shipped · seed matches the canvas at 12 months
					</span>
				</div>
			</div>

			<div className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-10">
				<Block
					title="PanelCard"
					note="The section shell — a rounded-box ground, optional header (title left, meta right) and footer. Two independent axes: `tone` (neutral / primary, the one emphasised card / dashed, its locked variant / deferred, not built yet) says what a panel is; `emphasis` (lead / standard / quiet) says how loudly it says it. Emphasis owns the ground only when the tone is neutral."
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
									{eur(UNCATEGORISED)} uncategorised
								</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/70">
								Body content goes here.
							</p>
						</PanelCard>
						<PanelCard
							tone="primary"
							title="One thing worth knowing"
							meta={
								<span className="text-xs text-base-content/70">
									Annualised · Snacks
								</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/80">
								The page's single tinted, primary-bordered element.
							</p>
						</PanelCard>
						<PanelCard
							tone="dashed"
							title="One thing worth knowing"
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
					title="PanelCard — emphasis"
					note="The reading hierarchy, shown at neutral tone where emphasis owns the ground. Six identical neutral panels in one column is what made the dashboard read as undifferentiated; colour cannot carry the difference in this theme, so ground, density and title size do. Previewed on base-100 — this catalogue's own ground is base-200, which would swallow the recessed variant."
				>
					<div className="grid gap-4 rounded-box bg-base-100 p-4 lg:grid-cols-3">
						<PanelCard
							emphasis="lead"
							title="Lead"
							meta={
								<span className="text-xs text-base-content/70">19px title</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/70">
								Raised and roomy — the panels the page is for.
							</p>
						</PanelCard>
						<PanelCard
							emphasis="standard"
							title="Standard"
							meta={
								<span className="text-xs text-base-content/70">16px title</span>
							}
						>
							<p className="px-5 py-4 text-base text-base-content/70">
								The unchanged baseline.
							</p>
						</PanelCard>
						<PanelCard
							emphasis="quiet"
							title="Quiet"
							meta={
								<span className="text-xs text-base-content/80">recessed</span>
							}
						>
							<p className="px-4 py-3 text-base text-base-content/80">
								Sunk onto base-200 with no outer border and tighter rows —
								supporting detail that recedes until looked at.
							</p>
						</PanelCard>
					</div>
				</Block>

				<Block
					title="StatTile"
					note="One KPI in the three-tile row. Mono uppercase label, display-size value in sans (equal-width digits read loose at 33px), muted sub-line."
				>
					<div className="grid gap-4 sm:grid-cols-3">
						<StatTile
							label="Total spent"
							value={eur(PERIOD_TOTAL)}
							sub="Across 128 receipts you reviewed and saved"
						/>
						<StatTile
							label="Receipts"
							value={128}
							sub="1 792 line items, all confirmed by you"
						/>
						<StatTile
							label="Average month"
							value={eur(Math.round(PERIOD_TOTAL / 12))}
							sub="Over 12 months"
						/>
					</div>
				</Block>

				<Block
					title="MetricBar"
					note="The one bar style page-wide: a 10px fully-rounded base-300 track with a single fill. primary = spend, neutral = the Mirror's grey, muted = the grouped chain row."
				>
					<div className="flex max-w-md flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-5">
						<MetricBar fraction={0.82} />
						<MetricBar fraction={0.55} tone="neutral" />
						<MetricBar fraction={0.13} tone="muted" />
					</div>
				</Block>

				<Block
					title="BarList"
					note="Label + amount + bar + optional meta line — no hover state. max-relative here (widest row fills the bar). Pass onSelect to make rows drill-down buttons with a hover tint."
				>
					<PanelCard title="Spend breakdown">
						<div className="px-5 py-4">
							<BarList rows={categoryRows} onSelect={() => undefined} />
						</div>
					</PanelCard>
				</Block>

				<Block
					title="StackedBar + StackedBarLegend"
					note="Two-part: Groceries (--spend-1) vs the summed rest (--spend-4), split by a 2px surface gap. The four-way breakdown is the legend's job — the bar does not try to hold four low-chroma segments apart."
				>
					<PanelCard title="Groceries vs the rest">
						<div className="flex flex-col gap-4 px-5 py-5">
							<StackedBar segments={SPLIT} />
							<StackedBarLegend segments={SPLIT} />
						</div>
					</PanelCard>
				</Block>

				<Block
					title="ColumnChart"
					note="Monthly spend. One colour; the in-progress month is hatched, not tinted. From md up every column is labelled — tallest and current at full weight, the rest muted; below md the labels drop (no room for twelve) and the table view carries the figures. No hover state."
				>
					<PanelCard title="Monthly spend">
						<div className="px-5 py-5">
							<ColumnChart columns={monthColumns} />
						</div>
					</PanelCard>
				</Block>

				<Block
					title="BarList — muted tail"
					note="Spend by chain. The grouped Independent / other row is dimmed and italic with a base-content/45 bar; it always sits next to a visible label."
				>
					<PanelCard title="Spend by chain">
						<div className="px-5 py-5">
							<BarList rows={CHAINS} />
						</div>
					</PanelCard>
				</Block>

				<Block
					title="Page states"
					note="The empty state replaces the whole dashboard when the user has never saved a receipt."
				>
					{/* The empty state fills the viewport by design; cap it here so
					    the gallery stays scannable. */}
					<div className="max-h-128 overflow-y-auto rounded-box border border-base-300 bg-base-100">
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
					title="BarList — the Mirror"
					note="One column of concentration bars in neutral grey — concentration is descriptive, so it does not wear the money colour. The route caps the list and keeps the rest behind a toggle; it dropped its old two-column split when the panel moved into a 7-of-12 grid slot."
				>
					<PanelCard title="The Mirror">
						<div className="px-5 py-4">
							<BarList rows={MIRROR.slice(0, 5)} scale="ratio" />
						</div>
					</PanelCard>
				</Block>
			</div>
		</div>
	);
}
