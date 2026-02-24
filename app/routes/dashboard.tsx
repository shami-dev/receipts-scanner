import type React from "react";
import { useState } from "react";
import { Link, redirect, useSearchParams } from "react-router";
import { auth } from "~/lib/auth.server";
import { authClient } from "~/lib/auth-client";
import {
	CATEGORY_DISPLAY_NAMES,
	type CategoryId,
} from "~/lib/receipt-taxonomy";
import {
	getSpendingsByCategoryForUserInRange,
	getSpendingsBySubcategoryForUserInRange,
	getTotalsForUserInRange,
} from "~/lib/receipts.server";

import type { Route } from "./+types/dashboard";

function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function getCurrentMonthRange(): {
	from: Date;
	to: Date;
	label: string;
} {
	const now = new Date();
	const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const from = startOfDay(firstOfThisMonth);
	const to = endOfDay(now);
	const label = now.toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
	});
	return { from, to, label };
}

function getPreviousCalendarMonthRange(): {
	from: Date;
	to: Date;
	label: string;
} {
	const now = new Date();
	const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
	const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
	const firstOfPrevMonth = new Date(
		lastOfPrevMonth.getFullYear(),
		lastOfPrevMonth.getMonth(),
		1,
	);
	const from = startOfDay(firstOfPrevMonth);
	const to = endOfDay(lastOfPrevMonth);
	const label = firstOfPrevMonth.toLocaleDateString("en-US", {
		month: "long",
		year: "numeric",
	});
	return { from, to, label };
}

function getYearToDateRange(): {
	from: Date;
	to: Date;
} {
	const now = new Date();
	const firstOfJan = new Date(now.getFullYear(), 0, 1);
	const from = startOfDay(firstOfJan);
	const to = endOfDay(now);
	return { from, to };
}

export async function loader({ request }: Route.LoaderArgs) {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) {
		return redirect("/login");
	}

	const url = new URL(request.url);
	const rangeParam = url.searchParams.get("range") ?? "current-month";
	const fromParam = url.searchParams.get("from") ?? "";
	const toParam = url.searchParams.get("to") ?? "";

	let from: Date | undefined;
	let to: Date | undefined;
	let rangeLabel: string;

	const now = new Date();
	const todayEnd = endOfDay(now);

	switch (rangeParam) {
		case "current-month": {
			const { from: f, to: t, label } = getCurrentMonthRange();
			from = f;
			to = t;
			rangeLabel = label;
			break;
		}
		case "month": {
			const { from: f, to: t, label } = getPreviousCalendarMonthRange();
			from = f;
			to = t;
			rangeLabel = label;
			break;
		}
		case "custom": {
			const fromParsed = fromParam ? Date.parse(`${fromParam}T00:00:00`) : NaN;
			const toParsed = toParam ? Date.parse(`${toParam}T00:00:00`) : NaN;
			if (
				Number.isNaN(fromParsed) ||
				Number.isNaN(toParsed) ||
				fromParsed > toParsed
			) {
				const { from: f, to: t, label } = getCurrentMonthRange();
				from = f;
				to = t;
				rangeLabel = label;
				break;
			}
			from = startOfDay(new Date(fromParsed));
			to = endOfDay(new Date(toParsed));
			rangeLabel = `${from.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} – ${to.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
			break;
		}
		case "6months": {
			const d = new Date(now);
			d.setDate(d.getDate() - 180);
			from = startOfDay(d);
			to = todayEnd;
			rangeLabel = "Last 6 months";
			break;
		}
		case "year": {
			const d = new Date(now);
			d.setDate(d.getDate() - 365);
			from = startOfDay(d);
			to = todayEnd;
			rangeLabel = "Last year";
			break;
		}
		default: {
			const { from: f, to: t, label } = getCurrentMonthRange();
			from = f;
			to = t;
			rangeLabel = label;
			break;
		}
	}

	const { from: ytdFrom, to: ytdTo } = getYearToDateRange();

	const [totals, spendingsByCategory, spendingsBySubcategory, ytdTotals] =
		await Promise.all([
			getTotalsForUserInRange(session.user.id, from, to),
			getSpendingsByCategoryForUserInRange(session.user.id, from, to),
			getSpendingsBySubcategoryForUserInRange(session.user.id, from, to),
			getTotalsForUserInRange(session.user.id, ytdFrom, ytdTo),
		]);

	const currentMonthIndex = now.getMonth();
	const monthCount = currentMonthIndex + 1;
	const avgMonthlySpentCents = ytdTotals.totalSpentCents / monthCount;

	return {
		user: session.user,
		totalSpentCents: totals.totalSpentCents,
		receiptCount: totals.receiptCount,
		avgMonthlySpentCents,
		spendingsByCategory,
		spendingsBySubcategory,
		rangeLabel,
		rangeParam,
		customFrom: rangeParam === "custom" ? fromParam : "",
		customTo: rangeParam === "custom" ? toParam : "",
	};
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
	const { user, rangeLabel, rangeParam, customFrom, customTo } = loaderData;
	const [searchParams, setSearchParams] = useSearchParams();

	const [activeTab, setActiveTab] = useState<
		"categories" | "subcategories" | "products"
	>("categories");

	const allDuplicates = searchParams.get("all_duplicates") === "1";
	const duplicatesSkipped = searchParams.get("duplicates_skipped") === "1";
	const duplicateFromReview = searchParams.get("duplicate") === "1";
	const filesParam = searchParams.get("files");
	const duplicateFiles = filesParam ? filesParam.split(",") : [];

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

	async function handleSignOut() {
		await authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					window.location.href = "/";
				},
			},
		});
	}

	// Group subcategories by category
	const subcategoriesByCategory = new Map<
		string,
		typeof loaderData.spendingsBySubcategory
	>();
	for (const subcat of loaderData.spendingsBySubcategory) {
		if (!subcategoriesByCategory.has(subcat.categoryId)) {
			subcategoriesByCategory.set(subcat.categoryId, []);
		}
		const categorySubcats = subcategoriesByCategory.get(subcat.categoryId);
		if (categorySubcats) {
			categorySubcats.push(subcat);
		}
	}

	// Sort categories by total amount
	const sortedCategories = [...loaderData.spendingsByCategory].sort(
		(a, b) => b.totalCents - a.totalCents,
	);

	return (
		<div className="min-h-screen p-4">
			<nav className="navbar bg-base-200 rounded-lg mb-6">
				<div className="flex-1">
					<Link to="/" className="btn btn-ghost text-xl">
						Receipts Scanner
					</Link>
				</div>
				<div className="flex-none gap-2">
					<span className="text-sm text-base-content/70">
						{user?.name ?? user?.email}
					</span>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={handleSignOut}
					>
						Sign out
					</button>
				</div>
			</nav>

			<main className="container mx-auto">
				{allDuplicates && duplicateFiles.length > 0 && (
					<div className="alert alert-info mb-6">
						<svg
							xmlns="http://www.w3.org/2000/svg"
							fill="none"
							viewBox="0 0 24 24"
							className="stroke-current shrink-0 w-6 h-6"
							aria-label="Info icon"
						>
							<title>Info</title>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth="2"
								d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<div>
							<h3 className="font-bold">All files were duplicates</h3>
							<div className="text-sm">
								{duplicateFiles.length === 1
									? "This file was already uploaded:"
									: "These files were already uploaded:"}
								<ul className="list-disc list-inside mt-1">
									{duplicateFiles.map((file) => (
										<li key={file}>{file}</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				)}

				{duplicateFromReview && (
					<div className="alert alert-info mb-6">
						<span>
							This receipt was already uploaded. It was not saved again.
						</span>
					</div>
				)}

				{duplicatesSkipped && duplicateFiles.length > 0 && (
					<div className="alert alert-warning mb-6">
						<svg
							xmlns="http://www.w3.org/2000/svg"
							className="stroke-current shrink-0 h-6 w-6"
							fill="none"
							viewBox="0 0 24 24"
							aria-label="Warning icon"
						>
							<title>Warning</title>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth="2"
								d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
							/>
						</svg>
						<div>
							<h3 className="font-bold">Some duplicates skipped</h3>
							<div className="text-sm">
								{duplicateFiles.length === 1
									? "This file was already uploaded and was skipped:"
									: "These files were already uploaded and were skipped:"}
								<ul className="list-disc list-inside mt-1">
									{duplicateFiles.map((file) => (
										<li key={file}>{file}</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				)}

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

				<div className="stats shadow bg-base-200 mb-6 w-full lg:w-auto">
					<div className="stat">
						<div className="stat-title">Total spent</div>
						<div className="stat-value text-primary">
							{new Intl.NumberFormat("de-DE", {
								style: "currency",
								currency: "EUR",
							}).format(loaderData.totalSpentCents / 100)}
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
							{new Intl.NumberFormat("de-DE", {
								style: "currency",
								currency: "EUR",
							}).format(loaderData.avgMonthlySpentCents / 100)}
						</div>
						<div className="stat-desc">
							Since Jan 1, {new Date().getFullYear()}
						</div>
					</div>
				</div>

				<div role="tablist" className="tabs tabs-bordered mb-6">
					<button
						type="button"
						role="tab"
						className={`tab ${activeTab === "categories" ? "tab-active" : ""}`}
						onClick={() => setActiveTab("categories")}
					>
						Categories
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${activeTab === "subcategories" ? "tab-active" : ""}`}
						onClick={() => setActiveTab("subcategories")}
					>
						Subcategories
					</button>
					<button
						type="button"
						role="tab"
						className={`tab ${activeTab === "products" ? "tab-active" : ""}`}
						onClick={() => setActiveTab("products")}
					>
						Products
					</button>
				</div>

				{activeTab === "categories" && (
					<div className="mb-6">
						{sortedCategories.length === 0 ? (
							<p className="text-base-content/70">
								No categorized spending in this period.
							</p>
						) : (
							(() => {
								const PASTEL_COLORS = [
									"#BFDBFE", // blue
									"#BBF7D0", // green
									"#FECACA", // pink/red
									"#FEF08A", // yellow
									"#E9D5FF", // purple
									"#BAE6FD", // sky
									"#D1FAE5", // emerald
									"#FECDD3", // rose
									"#FEF9C3", // pale yellow
								];
								const totalCents = sortedCategories.reduce(
									(sum, c) => sum + c.totalCents,
									0,
								);

								return (
									<div
										style={{
											background: "white",
											borderRadius: "1rem",
											border: "1.5px solid #d1d5db",
											padding: "1rem 1.25rem 1.25rem",
											maxWidth: "520px",
										}}
									>
										{/* Header */}
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												marginBottom: "0.5rem",
											}}
										>
											<span
												style={{
													fontWeight: 700,
													fontSize: "1rem",
													color: "#111827",
												}}
											>
												Categories
											</span>
											<span
												style={{
													fontWeight: 700,
													fontSize: "1rem",
													color: "#111827",
												}}
											>
												Total Spending
											</span>
										</div>
										<hr
											style={{
												borderColor: "#e5e7eb",
												marginBottom: "0.75rem",
											}}
										/>

										{/* Category rows */}
										{sortedCategories.map((categoryRow, index) => {
											const color = PASTEL_COLORS[index % PASTEL_COLORS.length];
											const pct =
												totalCents > 0
													? Math.round(
															(categoryRow.totalCents / totalCents) * 100,
														)
													: 0;
											const formattedAmount = new Intl.NumberFormat("de-DE", {
												style: "currency",
												currency: "EUR",
											}).format(categoryRow.totalCents / 100);
											const displayName =
												CATEGORY_DISPLAY_NAMES[
													categoryRow.categoryId as CategoryId
												] ?? categoryRow.categoryName;

											return (
												<div
													key={categoryRow.categoryId}
													style={{ marginBottom: "1rem" }}
												>
													{/* Name + Amount */}
													<div
														style={{
															display: "flex",
															justifyContent: "space-between",
															marginBottom: "0.3rem",
														}}
													>
														<span style={{ fontWeight: 500, color: "#111827" }}>
															{displayName}
														</span>
														<span style={{ fontWeight: 500, color: "#111827" }}>
															{formattedAmount}
														</span>
													</div>

													{/* Progress bar */}
													<div
														style={{
															width: "100%",
															height: "2rem",
															borderRadius: "0.5rem",
															border: "1.5px solid #d1d5db",
															background: "white",
															display: "flex",
															alignItems: "center",
															overflow: "hidden",
															position: "relative",
														}}
													>
														{/* Colored fill — slightly inset so it looks like a pill inside a pill */}
														<div
															style={{
																position: "absolute",
																top: "3px",
																bottom: "3px",
																left: "3px",
																width: `calc(${pct}% - 3px)`,
																background: color,
																borderRadius: "0.35rem",
																minWidth: pct > 0 ? "1.5rem" : "0",
																transition:
																	"width 0.6s cubic-bezier(0.4,0,0.2,1)",
															}}
														/>
														{/* % label — sits just after the fill */}
														<span
															style={{
																position: "absolute",
																left: `calc(${pct}% + 0.35rem)`,
																fontSize: "0.8rem",
																color: "#6b7280",
																whiteSpace: "nowrap",
															}}
														>
															{pct}%
														</span>
													</div>
												</div>
											);
										})}
									</div>
								);
							})()
						)}
					</div>
				)}

				{activeTab === "subcategories" && (
					<div className="mb-6">
						<h2 className="text-lg font-semibold mb-3">
							Spending by subcategory
						</h2>
						<p className="text-sm text-base-content/60 mb-3">{rangeLabel}</p>
						<p className="text-base-content/70">Coming soon...</p>
					</div>
				)}

				{activeTab === "products" && (
					<div className="mb-6">
						<h2 className="text-lg font-semibold mb-3">Spending by product</h2>
						<p className="text-sm text-base-content/60 mb-3">{rangeLabel}</p>
						<p className="text-base-content/70">Coming soon...</p>
					</div>
				)}
			</main>
		</div>
	);
}
