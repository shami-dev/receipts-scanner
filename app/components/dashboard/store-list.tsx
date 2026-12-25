import { useState } from "react";
import { Link } from "react-router";
import { ExpandToggle } from "~/components/dashboard/expand-toggle";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { describeCount, formatCurrency, formatShareLabel } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForStore } from "~/lib/receipts-link";
import type { StoreTableRow } from "~/lib/store-chain";

/** Stores shown before the "Show all" toggle. */
const STORE_CAP = 3;

interface StoreListProps {
	/** Ranked by spend, grouped tail last — `buildStoreTableRows` order. */
	rows: StoreTableRow[];
	/** The dashboard's selected period — carried through to a row's `/receipts` link. */
	period: DashboardPeriod;
}

/**
 * "Where you shopped" — the period's stores ranked by spend. Each row is a
 * rank, the store name, one line of figures (`€39.00 · 1 visit · 69%`) and a
 * full-width bar under both, with a "Show all" footer that expands past the top three.
 *
 * Rows are full-bleed and hairline-divided like By category and Top
 * subcategories, so they share `px-4`/`py-3`. Bars are max-relative: the
 * widest store fills the track, and the share printed on the row carries the
 * proportion of the total.
 *
 * The grouped tail (`Independent / other`) folds several stores under a label
 * that names none of them, so it is unranked, dimmed, muted-bar, and links
 * nowhere. Every other row opens its receipts wherever it is tapped.
 */
export function StoreList({ rows, period }: StoreListProps) {
	const [showAll, setShowAll] = useState(false);
	const maxCents = Math.max(...rows.map((row) => row.totalCents), 0);

	const visible = showAll ? rows : rows.slice(0, STORE_CAP);

	return (
		<div className="flex flex-col overflow-hidden rounded-b-box">
			<ol
				aria-label="Spending by store"
				className="flex flex-col divide-y divide-hairline last:*:last:rounded-b-box"
			>
				{visible.map((row) => {
					const fraction = maxCents > 0 ? row.totalCents / maxCents : 0;
					const tone = row.grouped ? "muted" : "primary";
					const name = row.grouped ? (
						row.name
					) : (
						<Link
							to={receiptsHrefForStore(row.name, period)}
							prefetch="intent"
							className="row-link text-link"
						>
							{row.name}
						</Link>
					);
					const nameTone = row.grouped ? "text-base-content/70 italic" : "";
					const rank = row.rank ?? "";
					return (
						<li
							key={row.name}
							className={`grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-3 ${row.grouped ? "" : "row-link-host"}`}
						>
							<span className="text-center font-medium font-mono text-sm tabular-nums">
								{rank}
							</span>
							{/* Name, then the bar directly under it, then the figures. From
							 * sm the amount and share move up to the right of the name (as
							 * in By category) so a long name truncates against them. */}
							<div className="flex min-w-0 flex-col gap-1">
								<div className="flex items-baseline justify-between gap-3">
									<span
										// `pb`/`-mb`: room for a link's hover underline, which sits a couple of
										// pixels below the text; `truncate` clips at its own box, and the pair
										// leaves the row's height alone.
										className={`-mb-[3px] min-w-0 truncate pb-[3px] text-sm leading-5 sm:text-base ${nameTone}`}
									>
										{name}
									</span>
									<span className="hidden shrink-0 items-baseline gap-2 font-mono text-sm tabular-nums sm:flex">
										{formatCurrency(row.totalCents)}
										<span className="w-11 text-right text-base-content/70">
											{formatShareLabel(row.sharePercent)}
										</span>
									</span>
								</div>
								<MetricBar className="mt-1" fraction={fraction} tone={tone} />
								<span className="truncate text-base-content/70 text-sm leading-5">
									{/* Phone keeps the figures here; from sm the name line
									 * carries amount and share. */}
									<span className="sm:hidden">
										{formatCurrency(row.totalCents)} ·{" "}
									</span>
									{describeVisits(row)} · avg {averagePerVisit(row)}
									<span className="sm:hidden">
										{" "}
										· {formatShareLabel(row.sharePercent)}
									</span>
								</span>
							</div>
						</li>
					);
				})}
			</ol>
			{rows.length > STORE_CAP && (
				<ExpandToggle
					expanded={showAll}
					onToggle={() => setShowAll((v) => !v)}
					collapsedLabel={`Show all ${rows.length} stores`}
				/>
			)}
		</div>
	);
}

function describeVisits(row: StoreTableRow): string {
	return describeCount(row.receiptCount, "visit");
}

/** Integer cents, rounded once here — the only place a division happens. */
function averagePerVisit(row: StoreTableRow): string {
	return formatCurrency(
		row.receiptCount > 0 ? Math.round(row.totalCents / row.receiptCount) : 0,
	);
}
