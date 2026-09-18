import { Link } from "react-router";
import { MetricBar } from "~/components/dashboard/metric-bar";
import { formatCurrency, formatShareLabel } from "~/lib/format";
import type { DashboardPeriod } from "~/lib/receipts-link";
import { receiptsHrefForStore } from "~/lib/receipts-link";
import type { StoreTableRow } from "~/lib/store-chain";

interface StoreTableProps {
	/** Ranked by spend, grouped tail last — `buildStoreTableRows` order. */
	rows: StoreTableRow[];
	/** The dashboard's selected period — carried through to a row's `/receipts` link. */
	period: DashboardPeriod;
}

/**
 * "By store" — a table, not a bar list, because the point of this panel is the
 * ranking read alongside `Spent`, `Trips` and `Share` side by side. A bar list
 * only has room for one figure a row.
 *
 * `Spent` wears a tinted pill — the figure the row ranks by. Nothing else on
 * the row is emphasised.
 *
 * The bar is the one column that comes and goes with the room. It shows while
 * the panel spans the page (`sm` up to `lg`) and again once a half-width panel
 * in the 2×2 grid is wide enough to hold it (`xl`); below `sm`, and in the
 * narrower half-width panel at `lg`, it would squeeze the figures, so it drops
 * out. Whichever column is showing takes the slack: the bar when it is there,
 * the store name when it is not.
 *
 * `Share` is of the period's store spend, which is the period's total spend —
 * `buildChainBreakdown` drops no cents — so it reads against By category.
 */
export function StoreTable({ rows, period }: StoreTableProps) {
	const maxCents = Math.max(...rows.map((row) => row.totalCents), 0);

	return (
		// Scrolls inside its own box as a backstop — a long store name or a
		// five-figure amount must not push the page sideways on a phone.
		<div className="overflow-x-auto">
			<table className="w-full text-sm">
				{/* The panel's own heading is adjacent visible text, but a reader
				 * landing on the table itself gets nothing from it. */}
				<caption className="sr-only">Spending by store</caption>
				<thead>
					<tr className="border-hairline border-b text-base-content/70">
						<th scope="col" className="w-7 py-2">
							<span className="sr-only">Rank</span>
						</th>
						{/* `w-full` exactly where the bar column below is hidden. */}
						<th
							scope="col"
							className="w-full py-2 pr-2 text-left font-medium sm:w-auto sm:pr-3 lg:w-full xl:w-auto"
						>
							Store
						</th>
						{/* The bar column. Its header is empty — the bar restates
						 * `Spent`. */}
						<th
							scope="col"
							className="hidden w-full sm:table-cell lg:hidden xl:table-cell"
						/>
						<th
							scope="col"
							className="py-2 pl-2 text-right font-medium sm:pl-3"
						>
							Spent
						</th>
						<th
							scope="col"
							className="py-2 pl-2 text-right font-medium sm:pl-3"
						>
							Trips
						</th>
						<th
							scope="col"
							className="hidden py-2 pl-4 text-right font-medium sm:table-cell"
						>
							Share
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.name} className="border-hairline-soft border-b">
							<td className="py-2 pr-2 text-right font-mono text-base-content/70 text-sm tabular-nums">
								{row.rank ?? ""}
							</td>
							<th
								scope="row"
								// The store name reads like a subcategory name — the 16px,
								// regular-weight list-row rung. The grouped tail is dimmed and
								// italic so it keeps receding. 14px on a phone.
								className={`py-2 pr-2 text-left font-normal text-sm sm:pr-3 sm:text-base ${
									row.grouped ? "text-base-content/70 italic" : ""
								}`}
							>
								{/* The grouped tail row (`Independent / other`) folds several
								 * shops under a label that names none of them, so it links
								 * nowhere — only a row that is one real chain or store does. */}
								{row.grouped ? (
									<span className="block max-w-28 truncate sm:max-w-40">
										{row.name}
									</span>
								) : (
									<Link
										to={receiptsHrefForStore(row.name, period)}
										className="text-link focus-ring block max-w-28 truncate sm:max-w-40"
									>
										{row.name}
									</Link>
								)}
								<span className="block text-base-content/70 text-xs">
									{describeShops(row)}
								</span>
							</th>
							<td className="hidden pr-3 sm:table-cell lg:hidden xl:table-cell">
								<MetricBar
									className="min-w-16"
									fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
									tone={row.grouped ? "muted" : "primary"}
								/>
							</td>
							<td className="whitespace-nowrap py-2 pl-2 text-right sm:pl-3">
								<span
									className={`inline-block rounded-field px-1 py-0.5 font-mono tabular-nums sm:px-2 ${
										row.grouped ? "bg-base-content/5" : "bg-primary/10"
									}`}
								>
									{formatCurrency(row.totalCents)}
								</span>
							</td>
							<td className="whitespace-nowrap py-2 pl-2 text-right font-mono text-base-content/70 tabular-nums sm:pl-3">
								{row.receiptCount}
							</td>
							<td className="hidden whitespace-nowrap py-2 pl-4 text-right font-mono text-base-content/70 tabular-nums sm:table-cell">
								{formatShareLabel(row.sharePercent)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** The second line under a store name — how many physical shops it covers,
 *  singular included: a lone branch reads as confirmation, not just a count
 *  that only shows up once there's more than one. */
function describeShops(row: StoreTableRow): string {
	const singular = row.grouped ? "shop" : "branch";
	const plural = row.grouped ? "shops" : "branches";
	return `${row.shopCount} ${row.shopCount === 1 ? singular : plural}`;
}
