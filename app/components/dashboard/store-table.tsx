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
 * The bar keeps the page's one `MetricBar` track and its own column, and it is
 * the column that takes a wide panel's slack (capped, with the store name
 * capped too) so the bar starts just past the longest name rather than the
 * gutter before the figures growing instead.
 *
 * `Share` is of the period's store spend, which is the period's total spend —
 * `buildChainBreakdown` drops no cents — so it reads against the donut.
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
					<tr className="border-base-300 border-b text-base-content/70">
						<th
							scope="col"
							className="py-1.5 pr-2 text-left font-medium sm:pr-3"
						>
							Store
						</th>
						{/* The slack column: the bar is the only thing on the row that can
						 * use extra width. Its header is empty — the bar restates `Spent`.
						 * Because it takes every spare pixel, the figure columns shrink to
						 * their minimum, so each of them is `whitespace-nowrap`. */}
						<th scope="col" className="hidden w-full sm:table-cell" />
						<th
							scope="col"
							className="py-1.5 pl-1.5 text-right font-medium sm:pl-3"
						>
							Spent
						</th>
						<th
							scope="col"
							className="py-1.5 pl-1.5 text-right font-medium sm:pl-3"
						>
							Trips
						</th>
						<th
							scope="col"
							className="whitespace-nowrap py-1.5 pl-1.5 text-right font-medium sm:pl-4"
						>
							Per trip
						</th>
						<th
							scope="col"
							className="hidden py-1.5 pl-4 text-right font-medium sm:table-cell"
						>
							Share
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.name} className="border-base-300/50 border-b">
							<th
								scope="row"
								className={`py-2 pr-3 text-left font-normal${
									row.grouped ? " text-base-content/70 italic" : ""
								}`}
							>
								{/* Capped rather than flexible: a store name is short, and
								 * letting it take the slack would park the bar against the
								 * figures at the far edge of a wide panel. */}
								<span className="block max-w-20 truncate sm:max-w-56">
									{row.name}
								</span>
								{describeShops(row) && (
									<span className="block text-base-content/70 text-xs">
										{describeShops(row)}
									</span>
								)}
							</th>
							<td className="hidden px-3 sm:table-cell">
								<MetricBar
									className="max-w-xl"
									fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
									tone={row.grouped ? "muted" : "primary"}
								/>
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right font-mono tabular-nums sm:pl-3">
								{formatCurrency(row.totalCents)}
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right font-mono text-base-content/70 tabular-nums sm:pl-3">
								{row.receiptCount}
								{row.itemsPerTrip !== null && (
									<span className="hidden text-xs sm:block">
										{describeItemsPerTrip(row.itemsPerTrip)}
									</span>
								)}
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right sm:pl-4">
								<span
									className={`inline-block rounded-field px-1 py-0.5 sm:px-2 font-mono tabular-nums ${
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

/** Basket size, under the trip count — "22 trips of about 18 items". Rounded to
 *  whole lines (the figure is the shape of a trip, not an accounting one) but
 *  never down to a "0 items" that would read as nothing scanned. */
function describeItemsPerTrip(itemsPerTrip: number): string {
	if (itemsPerTrip < 1) return "<1 item";
	const rounded = Math.round(itemsPerTrip);
	return `${rounded} ${rounded === 1 ? "item" : "items"}`;
}
