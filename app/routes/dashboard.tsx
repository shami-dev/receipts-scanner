import type React from "react";
import { useRef } from "react";
import { useSearchParams } from "react-router";
import { StatTile } from "~/components/dashboard/stat-tile";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import {
	SpendingBreakdown,
	type SpendingRow,
} from "~/components/spending-breakdown";
import {
	getAllTimeRange,
	monthsInRange,
	resolveDateRange,
} from "~/lib/date-range";
import { formatCurrency } from "~/lib/format";
import {
	type Concentration,
	describeConcentration,
	subcategoryDiversity,
} from "~/lib/insights";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
} from "~/lib/receipt-taxonomy";
import {
	getFirstReceiptDateForUser,
	getProductSpendWithinSubcategoryForUserInRange,
	getSpendingsByCategoryForUserInRange,
	getSpendingsByProductForUserInRange,
	getSpendingsBySubcategoryForUserInRange,
	getTotalsForUserInRange,
	type SpendingByProductRow,
} from "~/lib/receipts.server";
import { requireUser } from "~/lib/require-user.server";

import type { Route } from "./+types/dashboard";

const PERIOD_TABS = [
	{ id: "current-month", label: "Current month" },
	{ id: "3months", label: "3 months" },
	{ id: "6months", label: "6 months" },
	{ id: "12months", label: "12 months" },
	{ id: "all-time", label: "All time" },
	{ id: "custom", label: "Custom" },
] as const;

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

	let from: Date;
	let to: Date;
	let rangeLabel: string;
	if (rangeParam === "all-time") {
		const firstReceiptDate = await getFirstReceiptDateForUser(user.id);
		({ from, to, label: rangeLabel } = getAllTimeRange(firstReceiptDate, now));
	} else {
		({
			from,
			to,
			label: rangeLabel,
		} = resolveDateRange(rangeParam, fromParam, toParam, now));
	}

	const [totals, breakdown] = await Promise.all([
		getTotalsForUserInRange(user.id, from, to),
		loadBreakdown(tab, user.id, from, to),
	]);

	// The period's own span, not a fixed year-to-date divisor — so the average
	// moves with the tabs like everything else on the page.
	const periodMonths = monthsInRange(from, to);
	const avgMonthlySpentCents = totals.totalSpentCents / periodMonths;

	return {
		totalSpentCents: totals.totalSpentCents,
		receiptCount: totals.receiptCount,
		itemCount: totals.itemCount,
		avgMonthlySpentCents,
		periodMonths,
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
		<main className="mx-auto flex max-w-7xl flex-col gap-7">
			<div className="flex flex-wrap items-end justify-between gap-6">
				<div>
					<h1 className="font-semibold text-2xl tracking-tight">
						What you bought
					</h1>
					<p className="mt-1 text-base-content/70 text-sm">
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
								<span className="font-mono text-2xs text-base-content/55 uppercase tracking-wide">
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
								<span className="font-mono text-2xs text-base-content/55 uppercase tracking-wide">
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
					value={formatCurrency(loaderData.totalSpentCents)}
					sub={`Across ${loaderData.receiptCount} receipt${loaderData.receiptCount === 1 ? "" : "s"} you reviewed and saved`}
				/>
				<StatTile
					label="Receipts"
					value={loaderData.receiptCount}
					sub={`${loaderData.itemCount.toLocaleString("en-IE")} line item${loaderData.itemCount === 1 ? "" : "s"}, all confirmed by you`}
				/>
				<StatTile
					label="Average month"
					value={formatCurrency(loaderData.avgMonthlySpentCents)}
					sub={
						loaderData.periodMonths === 1
							? "This month so far"
							: `Over ${loaderData.periodMonths} months`
					}
				/>
			</section>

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
							review are left out here.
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
