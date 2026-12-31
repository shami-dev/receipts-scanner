import { useState } from "react";
import { Link } from "react-router";
import { LIST_ROW, ListToggle } from "~/components/ui/list-section";
import { formatCurrency, formatShareLabel } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForStore } from "~/lib/receipts-link";
import type { StoreTableRow } from "~/lib/store-chain";
import { displayStoreName } from "~/lib/store-name";

/** Stores shown before the "Show all" toggle. */
const STORE_CAP = 3;

interface StoreListProps {
	/** Ranked by spend, grouped tail last — `buildStoreTableRows` order. */
	rows: StoreTableRow[];
	/** The dashboard's selected period — carried through to a row's `/receipts` link. */
	period: DashboardPeriod;
}

/**
 * "Where you shopped" — the period's stores ranked by spend: name, amount and
 * share, over a thin bar as long as that share, so the bars add up to one full
 * track. Past the top three, "Show all" opens the rest.
 *
 * Each row is a link to its receipts in the same period. The grouped tail
 * (`Independent / other`) folds several stores under a label that names none of
 * them, so it is muted and links nowhere.
 */
export function StoreList({ rows, period }: StoreListProps) {
	const [showAll, setShowAll] = useState(false);
	const visible = showAll ? rows : rows.slice(0, STORE_CAP);

	return (
		<>
			<ol aria-label="Spending by store">
				{visible.map((row) => (
					<li key={row.name}>
						{row.grouped ? (
							<div className={`py-3 ${LIST_ROW}`}>
								<StoreFigures row={row} />
							</div>
						) : (
							<Link
								to={receiptsHrefForStore(row.name, period)}
								prefetch="intent"
								className={`row-wash block py-3 ${LIST_ROW}`}
							>
								<StoreFigures row={row} />
							</Link>
						)}
					</li>
				))}
			</ol>
			{rows.length > STORE_CAP && (
				<ListToggle
					expanded={showAll}
					onToggle={() => setShowAll((v) => !v)}
					collapsedLabel={`Show all ${rows.length} stores`}
				/>
			)}
		</>
	);
}

function StoreFigures({ row }: { row: StoreTableRow }) {
	return (
		<>
			<span className="flex items-baseline gap-3 text-sm">
				<span
					className={`wrap-anywhere min-w-0 flex-1 ${row.grouped ? "text-base-content/80 italic" : ""}`}
				>
					{displayStoreName(row.name)}
				</span>
				<span className="font-mono tabular-nums">
					{formatCurrency(row.totalCents)}
				</span>
				<span className="w-8 text-right font-mono text-base-content/80 text-xs tabular-nums">
					{formatShareLabel(row.sharePercent)}
				</span>
			</span>
			<span
				aria-hidden="true"
				className="mt-2 block h-1 overflow-hidden rounded-sm bg-track"
			>
				<span
					className={`block h-1 rounded-sm ${row.grouped ? "bg-base-content/55" : "bg-base-content"}`}
					style={{ width: `${Math.max(0, Math.min(100, row.sharePercent))}%` }}
				/>
			</span>
		</>
	);
}
