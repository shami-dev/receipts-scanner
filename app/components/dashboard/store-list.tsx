import { useState } from "react";
import { Link } from "react-router";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { CaretDownIcon, CaretRightIcon } from "~/components/icons";
import { formatCurrency, formatShareLabel } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForStore } from "~/lib/receipts-link";
import type { StoreTableRow } from "~/lib/store-chain";

/** Stores shown before the "View all stores" toggle. */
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
 * full-width bar under both, with a "View all stores" footer that expands past the top three.
 *
 * Rows are full-bleed and hairline-divided like By category and Top
 * subcategories, so they share `px-4`/`py-3`. Bars are max-relative: the
 * widest store fills the track, and the share printed on the row carries the
 * proportion of the total.
 *
 * The grouped tail (`Independent / other`) folds several shops under a label
 * that names none of them, so it is unranked, dimmed, muted-bar, and links
 * nowhere.
 */
export function StoreList({ rows, period }: StoreListProps) {
	const [showAll, setShowAll] = useState(false);
	const maxCents = Math.max(...rows.map((row) => row.totalCents), 0);

	const visible = showAll ? rows : rows.slice(0, STORE_CAP);
	const Caret = showAll ? CaretDownIcon : CaretRightIcon;

	return (
		<div className="flex flex-col overflow-hidden rounded-b-box">
			<ol
				aria-label="Spending by store"
				className="flex flex-col divide-y divide-hairline"
			>
				{visible.map((row) => {
					const fraction = maxCents > 0 ? row.totalCents / maxCents : 0;
					const tone = row.grouped ? "muted" : "primary";
					const name = row.grouped ? (
						row.name
					) : (
						<Link
							to={receiptsHrefForStore(row.name, period)}
							className="text-link focus-ring rounded-field"
						>
							{row.name}
						</Link>
					);
					const nameTone = row.grouped ? "text-base-content/70 italic" : "";
					const rank = row.rank ?? "";
					return (
						<li
							key={row.name}
							className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-3"
						>
							<span className="text-center font-medium font-mono text-sm tabular-nums">
								{rank}
							</span>
							{/* One layout at every width: the name line carries amount and
							 * share at the right (as in By category), so a long name
							 * truncates against them; the bar sits directly under it and
							 * spans the row; visits and average close it. */}
							<div className="flex min-w-0 flex-col gap-1">
								<div className="flex items-baseline justify-between gap-3">
									<span
										className={`min-w-0 truncate text-sm leading-5 sm:text-base ${nameTone}`}
									>
										{name}
									</span>
									<span className="flex shrink-0 items-baseline gap-2 font-mono text-sm tabular-nums">
										{formatCurrency(row.totalCents)}
										<span className="w-11 text-right text-base-content/70">
											{formatShareLabel(row.sharePercent)}
										</span>
									</span>
								</div>
								<MetricBar className="mt-1" fraction={fraction} tone={tone} />
								<span className="truncate text-base-content/70 text-sm leading-5">
									{describeVisits(row)} · avg {averagePerVisit(row)}
								</span>
							</div>
						</li>
					);
				})}
			</ol>
			{rows.length > STORE_CAP && (
				<button
					type="button"
					aria-expanded={showAll}
					onClick={() => setShowAll((v) => !v)}
					className="focus-ring-inset flex cursor-pointer items-center justify-between border-hairline border-t px-4 py-3 font-medium text-link text-sm transition-colors hover:bg-wash"
				>
					{showAll ? "Show fewer" : "View all stores"}
					<Caret aria-hidden="true" className="h-4 w-4 text-base-content/70" />
				</button>
			)}
		</div>
	);
}

function describeVisits(row: StoreTableRow): string {
	return `${row.receiptCount} ${row.receiptCount === 1 ? "visit" : "visits"}`;
}

/** Integer cents, rounded once here — the only place a division happens. */
function averagePerVisit(row: StoreTableRow): string {
	return formatCurrency(
		row.receiptCount > 0 ? Math.round(row.totalCents / row.receiptCount) : 0,
	);
}
