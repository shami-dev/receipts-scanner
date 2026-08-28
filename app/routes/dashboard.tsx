import type React from "react";
import { useRef } from "react";
import { Link, useSearchParams } from "react-router";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import {
	SpendingBreakdown,
	type SpendingRow,
} from "~/components/spending-breakdown";
import { getYearToDateRange, resolveDateRange } from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";
import {
	type Concentration,
	describeConcentration,
	describeOpportunityCost,
	opportunityCost,
	subcategoryDiversity,
} from "~/lib/insights";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
} from "~/lib/receipt-taxonomy";
import {
	getProductSpendWithinSubcategoryForUserInRange,
	getSpendingsByCategoryForUserInRange,
	getSpendingsByProductForUserInRange,
	getSpendingsBySubcategoryForUserInRange,
	getTotalsForUserInRange,
	type SpendingByProductRow,
} from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/dashboard";

const TABS = [
	{ id: "categories", label: "Categories" },
	{ id: "subcategories", label: "Subcategories" },
	{ id: "products", label: "Products" },
	{ id: "diversity", label: "Diversity" },
] as const;

type TabId = (typeof TABS)[number]["id"];

type DiversityRow = SpendingRow & { concentration: Concentration };

type BreakdownResult =
	| { tab: "categories"; rows: SpendingRow[] }
	| { tab: "subcategories"; rows: SpendingRow[] }
	| { tab: "products"; rows: SpendingByProductRow[] }
	| { tab: "diversity"; rows: DiversityRow[] };

async function loadBreakdown(
	tab: TabId,
	userId: string,
	from: Date | undefined,
	to: Date | undefined,
): Promise<BreakdownResult> {
	switch (tab) {
		case "subcategories": {
			const rows = await getSpendingsBySubcategoryForUserInRange(
				userId,
				from,
				to,
			);
			return {
				tab,
				rows: rows
					.map((s) => ({
						id: s.subcategoryId,
						name: s.subcategoryName ?? s.subcategoryId,
						totalCents: s.totalCents,
					}))
					.sort((a, b) => b.totalCents - a.totalCents),
			};
		}
		case "products": {
			const rows = await getSpendingsByProductForUserInRange(userId, from, to);
			return {
				tab,
				rows: [...rows].sort((a, b) => b.totalCents - a.totalCents),
			};
		}
		case "diversity": {
			const rows = await getProductSpendWithinSubcategoryForUserInRange(
				userId,
				from,
				to,
			);
			// `totalCents` here is the concentration total, which drops any
			// product that nets to zero or below — so a subcategory's figure can
			// sit a few cents under the same subcategory on the Subcategories tab
			// when a line was fully refunded. Deliberate: the Mirror is a
			// spend-diversity view, and a zero-spend product is not a "kind".
			return {
				tab,
				rows: subcategoryDiversity(rows).map((group) => ({
					id: group.id,
					name: group.name,
					totalCents: group.totalCents,
					concentration: group.concentration,
				})),
			};
		}
		default: {
			const rows = await getSpendingsByCategoryForUserInRange(userId, from, to);
			return {
				tab: "categories",
				rows: rows
					.map((c) => ({
						id: c.categoryId,
						name:
							CATEGORY_DISPLAY_NAMES[c.categoryId as CategoryId] ??
							c.categoryName,
						totalCents: c.totalCents,
					}))
					.sort((a, b) => b.totalCents - a.totalCents),
			};
		}
	}
}

export async function loader({ request }: Route.LoaderArgs) {
	const user = await requireUser(request);

	const url = new URL(request.url);
	const rangeParam = url.searchParams.get("range") ?? "current-month";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";
	const tabParam = url.searchParams.get("tab") ?? "";
	const tab: TabId = TABS.some((t) => t.id === tabParam)
		? (tabParam as TabId)
		: "categories";

	const now = new Date();
	const {
		from,
		to,
		label: rangeLabel,
	} = resolveDateRange(rangeParam, fromParam, toParam, now);

	const { from: ytdFrom, to: ytdTo } = getYearToDateRange(now);

	const [totals, breakdown, ytdTotals, ytdSubcategories] = await Promise.all([
		getTotalsForUserInRange(user.id, from, to),
		loadBreakdown(tab, user.id, from, to),
		getTotalsForUserInRange(user.id, ytdFrom, ytdTo),
		// Pantry-only: the opportunity cost annualises what a household spends
		// on grocery treats, so a restaurant bill or a non-food line is not
		// part of the question. The Subcategories tab above deliberately reads
		// the same query unfiltered — it is a spend breakdown, not an insight.
		getSpendingsBySubcategoryForUserInRange(user.id, ytdFrom, ytdTo, {
			pantryOnly: true,
		}),
	]);

	const currentMonthIndex = now.getMonth();
	const monthCount = currentMonthIndex + 1;
	const avgMonthlySpentCents = ytdTotals.totalSpentCents / monthCount;
	// `monthCount` is the month ordinal (Aug -> 8), so it slightly over-projects
	// mid-month. Deliberately the same divisor `avgMonthlySpentCents` uses, to
	// keep the two stats telling one consistent story.
	const opportunity = opportunityCost(ytdSubcategories, monthCount);

	return {
		totalSpentCents: totals.totalSpentCents,
		receiptCount: totals.receiptCount,
		avgMonthlySpentCents,
		opportunity,
		breakdown,
		rangeLabel,
		rangeParam,
		customFrom: rangeParam === "custom" ? fromParam : "",
		customTo: rangeParam === "custom" ? toParam : "",
	};
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const { rangeLabel, rangeParam, customFrom, customTo, breakdown } =
		loaderData;
	const [searchParams, setSearchParams] = useSearchParams();
	const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

	function setTab(tab: TabId) {
		const next = new URLSearchParams(searchParams);
		next.set("tab", tab);
		setSearchParams(next);
	}

	function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
		const currentIndex = TABS.findIndex((t) => t.id === breakdown.tab);
		let nextIndex: number | null = null;
		if (e.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
		else if (e.key === "ArrowLeft")
			nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
		else if (e.key === "Home") nextIndex = 0;
		else if (e.key === "End") nextIndex = TABS.length - 1;

		if (nextIndex !== null) {
			e.preventDefault();
			const nextTab = TABS[nextIndex].id;
			setTab(nextTab);
			tabRefs.current[nextIndex]?.focus();
		}
	}

	function setRange(range: string, from?: string, to?: string) {
		const next = new URLSearchParams(searchParams);
		next.set("range", range);
		next.delete("from");
		next.delete("to");
		if (range === "custom" && from && to) {
			next.set("from", from);
			next.set("to", to);
		}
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
		<main className="container mx-auto">
			<div className="flex justify-between items-center mb-4">
				<h1 className="text-2xl font-bold">Dashboard</h1>
				<Link to="/upload" className="btn btn-primary">
					Upload receipts
				</Link>
			</div>

			<div className="mb-6">
				<p className="text-sm font-medium text-base-content/70 mb-2">
					Spending period
				</p>
				<div
					role="tablist"
					className="tabs tabs-boxed bg-base-200 p-1 rounded-lg inline-flex flex-wrap gap-1"
				>
					<button
						type="button"
						role="tab"
						className={`tab ${rangeParam === "current-month" ? "tab-active" : ""}`}
						onClick={() => setRange("current-month")}
					>
						Current month
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${rangeParam === "month" ? "tab-active" : ""}`}
						onClick={() => setRange("month")}
					>
						Last month
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${rangeParam === "custom" ? "tab-active" : ""}`}
						onClick={() => setRange("custom")}
					>
						Custom
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${rangeParam === "6months" ? "tab-active" : ""}`}
						onClick={() => setRange("6months")}
					>
						Last 6 months
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${rangeParam === "year" ? "tab-active" : ""}`}
						onClick={() => setRange("year")}
					>
						Last year
					</button>
				</div>

				{rangeParam === "custom" && (
					<form
						onSubmit={handleCustomApply}
						className="mt-3 flex flex-wrap items-end gap-3"
					>
						<label className="form-control">
							<span className="label-text">From</span>
							<input
								type="date"
								name="customFrom"
								className="input input-bordered input-sm w-40"
								defaultValue={customFrom}
							/>
						</label>
						<label className="form-control">
							<span className="label-text">To</span>
							<input
								type="date"
								name="customTo"
								className="input input-bordered input-sm w-40"
								defaultValue={customTo}
							/>
						</label>
						<button type="submit" className="btn btn-primary btn-sm">
							Apply
						</button>
					</form>
				)}
			</div>

			<div className="stats stats-vertical lg:stats-horizontal shadow bg-base-200 mb-6 w-full lg:w-auto">
				<div className="stat">
					<div className="stat-title">Total spent</div>
					<div className="stat-value text-primary">
						{formatCurrency(loaderData.totalSpentCents)}
					</div>
					<div className="stat-desc">
						{loaderData.receiptCount} receipt
						{loaderData.receiptCount === 1 ? "" : "s"} processed
					</div>
					<div className="stat-desc text-base-content/60">{rangeLabel}</div>
				</div>

				<div className="stat">
					<div className="stat-title">Avg. monthly spendings</div>
					<div className="stat-value text-secondary">
						{formatCurrency(loaderData.avgMonthlySpentCents)}
					</div>
					<div className="stat-desc">
						Since Jan 1, {new Date().getFullYear()}
					</div>
				</div>

				{loaderData.opportunity && (
					<div className="stat">
						<div className="stat-title">Opportunity cost</div>
						<div className="stat-value text-accent">
							{formatCurrency(loaderData.opportunity.annualCents)}
						</div>
						<div className="stat-desc">
							{loaderData.opportunity.subcategoryName}, projected over a year
						</div>
						<div className="stat-desc text-base-content/60">
							{describeOpportunityCost(loaderData.opportunity)}
						</div>
					</div>
				)}
			</div>

			<div
				role="tablist"
				className="tabs tabs-bordered mb-6"
				onKeyDown={handleTabKeyDown}
			>
				{TABS.map((t, i) => (
					<button
						key={t.id}
						ref={(el) => {
							tabRefs.current[i] = el;
						}}
						type="button"
						role="tab"
						id={`tab-${t.id}`}
						aria-selected={breakdown.tab === t.id}
						aria-controls={`panel-${t.id}`}
						tabIndex={breakdown.tab === t.id ? 0 : -1}
						className={`tab ${breakdown.tab === t.id ? "tab-active" : ""}`}
						onClick={() => setTab(t.id)}
					>
						{t.label}
					</button>
				))}
			</div>

			<div
				role="tabpanel"
				id={`panel-${breakdown.tab}`}
				aria-labelledby={`tab-${breakdown.tab}`}
				className="mb-6"
			>
				{breakdown.tab === "categories" && (
					<SpendingBreakdown
						title="Categories"
						items={breakdown.rows}
						emptyMessage="No categorized spending in this period."
					/>
				)}

				{breakdown.tab === "subcategories" && (
					<SpendingBreakdown
						title="Subcategories"
						items={breakdown.rows}
						emptyMessage="No subcategory spending in this period."
					/>
				)}

				{breakdown.tab === "products" && (
					<>
						<h2 className="text-lg font-semibold mb-3">Spending by product</h2>
						<p className="text-sm text-base-content/60 mb-3">{rangeLabel}</p>
						<SpendingBreakdown
							title="Products"
							items={breakdown.rows}
							emptyMessage="No product purchases in this period."
							renderMeta={(row) =>
								`Purchased ${row.purchaseCount} ${
									row.purchaseCount === 1 ? "time" : "times"
								}`
							}
						/>
					</>
				)}

				{breakdown.tab === "diversity" && (
					<>
						<h2 className="text-lg font-semibold mb-3">Spending diversity</h2>
						<p className="text-sm text-base-content/60 mb-3">
							How much of each subcategory's spend goes to one product.{" "}
							{rangeLabel}
						</p>
						{/* The filtering has to be visible, or a total that quietly
						    disagrees with the Subcategories tab reads as a bug. */}
						<p className="text-sm text-base-content/60 mb-3">
							Groceries only — receipts and lines marked as non-grocery during
							review are left out, here and in the opportunity cost.
						</p>
						<SpendingBreakdown
							title="Subcategories"
							items={breakdown.rows}
							emptyMessage="No categorized spending to reflect on in this period."
							renderMeta={(row) => describeConcentration(row.concentration)}
						/>
					</>
				)}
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
