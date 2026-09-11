import { MetricBar } from "~/components/dashboard/metric-bar";
import { formatCurrency } from "~/lib/format";
import type { StoreTableRow } from "~/lib/store-chain";

interface StoreTableProps {
	/** Ranked by spend, grouped tail last — `buildStoreTableRows` order. */
	rows: StoreTableRow[];
}

/**
 * "By store" — a table, not a bar list, because the point of this panel is the
 * trip economics rather than the ranking: `Trips` and `Per trip` are what the
 * app knows that a bank statement does not. A bar list can carry one number a
 * row; this needs four side by side.
 *
 * `Per trip` wears a tinted pill — it is the one figure here a reader could not
 * have got anywhere else, and the column that earns the panel. Nothing else on
 * the row is emphasised.
 *
 * The bar is the one column that comes and goes with the room. It shows while
 * the panel spans the page (`sm` up to `lg`) and again once a half-width panel
 * in the 2×2 grid is wide enough to hold it (`xl`); below `sm`, and in the
 * narrower half-width panel at `lg`, it would squeeze the four figures, so it
 * drops out. Whichever column is showing takes the slack: the bar when it is
 * there, the store name when it is not.
 *
 * `Share` is of the period's store spend, which is the period's total spend —
 * `buildChainBreakdown` drops no cents — so it reads against By category.
 */
export function StoreTable({ rows }: StoreTableProps) {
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
							className="whitespace-nowrap py-2 pl-2 text-right font-medium sm:pl-4"
						>
							Per trip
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
							<th
								scope="row"
								// The store name reads like a subcategory name — the 16px,
								// regular-weight list-row rung. The grouped tail is dimmed and
								// italic so it keeps receding. 14px on a phone, where the name
								// column is 5rem.
								className={`py-2 pr-2 text-left font-normal text-sm sm:pr-3 sm:text-base ${
									row.grouped ? "text-base-content/70 italic" : ""
								}`}
							>
								{/* Figures stay on the 14px rung, so the room for them comes
								 * out of the name: 5rem on a phone, 7rem in the half-width
								 * panel at `lg`, where four figures fill most of the row. */}
								<span className="block max-w-20 truncate sm:max-w-40 lg:max-w-28 xl:max-w-40">
									{row.name}
								</span>
								{describeShops(row) && (
									<span className="block text-base-content/70 text-xs">
										{describeShops(row)}
									</span>
								)}
							</th>
							<td className="hidden pr-3 sm:table-cell lg:hidden xl:table-cell">
								<MetricBar
									className="min-w-16"
									fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
									tone={row.grouped ? "muted" : "primary"}
								/>
							</td>
							<td className="whitespace-nowrap py-2 pl-2 text-right font-mono tabular-nums sm:pl-3">
								{formatCurrency(row.totalCents)}
							</td>
							<td className="whitespace-nowrap py-2 pl-2 text-right font-mono text-base-content/70 tabular-nums sm:pl-3">
								{row.receiptCount}
							</td>
							<td className="whitespace-nowrap py-2 pl-2 text-right sm:pl-4">
								<span
									className={`inline-block rounded-field px-1 py-0.5 font-mono tabular-nums sm:px-2 ${
										row.grouped ? "bg-base-content/5" : "bg-primary/10"
									}`}
								>
									{formatCurrency(row.perTripCents)}
								</span>
							</td>
							<td className="hidden whitespace-nowrap py-2 pl-4 text-right font-mono text-base-content/70 tabular-nums sm:table-cell">
								{row.sharePercent.toFixed(1)}%
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** The second line under a store name, when one name is more than one shop. */
function describeShops(row: StoreTableRow): string | null {
	if (row.shopCount < 2) return null;
	return row.grouped ? `${row.shopCount} shops` : `${row.shopCount} branches`;
}
