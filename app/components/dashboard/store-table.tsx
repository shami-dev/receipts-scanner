import { formatCurrency } from "~/lib/format";
import type { StoreTableRow } from "~/lib/store-chain";

interface StoreTableProps {
	/** Ranked by spend, grouped tail last — `buildStoreTableRows` order. */
	rows: StoreTableRow[];
}

/**
 * "By store" — a table, not a bar list, because the point of this panel is the
 * third and fourth columns rather than the ranking: `Trips` and `Per trip` are
 * what the app knows that a bank statement does not. A bar list can show one
 * number per row; trip economics needs them side by side.
 *
 * The spend bar is therefore drawn *behind* the figure in its own cell instead
 * of taking a column of its own — the page's one `MetricBar` track would have
 * cost the width the averages need, and a shaded cell says the same thing in
 * the space the number already occupies. It is max-relative, like every other
 * bar here: a ranking, with the share printed beside it.
 *
 * `Share` is of the period's store spend, which is the period's total spend —
 * `buildChainBreakdown` drops no cents — so it reads against the donut.
 */
export function StoreTable({ rows }: StoreTableProps) {
	const maxCents = Math.max(...rows.map((row) => row.totalCents), 0);

	return (
		<table className="w-full text-sm">
			{/* The panel's own heading is adjacent visible text, but a reader
			 * landing on the table itself gets nothing from it. */}
			<caption className="sr-only">Spending by store</caption>
			<thead>
				<tr className="border-base-300 border-b text-base-content/70">
					<th scope="col" className="py-1.5 text-left font-medium">
						Store
					</th>
					{/* The slack column: the bar behind the figures is the only thing
					 * on the row that can use extra width, so a wide panel grows it
					 * rather than the gutters between the numbers. */}
					<th scope="col" className="w-full py-1.5 pl-3 text-right font-medium">
						Spent
					</th>
					<th scope="col" className="py-1.5 pl-3 text-right font-medium">
						Trips
					</th>
					<th scope="col" className="py-1.5 pl-3 text-right font-medium">
						Per trip
					</th>
					<th
						scope="col"
						className="hidden py-1.5 pl-3 text-right font-medium sm:table-cell"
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
							className={`py-1.5 pr-3 text-left font-normal${
								row.grouped ? " text-base-content/70 italic" : ""
							}`}
						>
							{/* Capped rather than flexible: a store name is short, and
							 * letting it take the slack would push the bar and the figures
							 * to the far edge of a wide panel. */}
							<span className="block max-w-40 truncate sm:max-w-56">
								{row.name}
							</span>
							{describeShops(row) && (
								<span className="block text-2xs text-base-content/70">
									{describeShops(row)}
								</span>
							)}
						</th>
						{/* The figure sits on top of its own bar: `relative` here, and an
						 * `absolute` track inset from the cell's own vertical padding. */}
						<td className="relative py-1.5 pl-3 text-right font-mono tabular-nums">
							<span
								aria-hidden="true"
								className={`absolute inset-y-1 right-0 rounded-sm ${
									row.grouped ? "bg-base-content/10" : "bg-primary/15"
								}`}
								style={{
									width: `${
										maxCents > 0
											? ((row.totalCents / maxCents) * 100).toFixed(1)
											: 0
									}%`,
								}}
							/>
							<span className="relative">{formatCurrency(row.totalCents)}</span>
						</td>
						<td className="py-1.5 pl-3 text-right font-mono text-base-content/70 tabular-nums">
							{row.receiptCount}
						</td>
						<td className="py-1.5 pl-3 text-right font-mono tabular-nums">
							{formatCurrency(row.perTripCents)}
							{row.itemsPerTrip !== null && (
								<span className="block text-2xs text-base-content/70">
									{describeItemsPerTrip(row.itemsPerTrip)}
								</span>
							)}
						</td>
						<td className="hidden py-1.5 pl-3 text-right font-mono text-base-content/70 tabular-nums sm:table-cell">
							{row.sharePercent.toFixed(1)}%
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** The second line under a store name, when one name is more than one shop. */
function describeShops(row: StoreTableRow): string | null {
	if (row.shopCount < 2) return null;
	return row.grouped ? `${row.shopCount} shops` : `${row.shopCount} branches`;
}

/** Basket size, as the sub-line of `Per trip`. Rounded to whole lines — the
 *  figure is a rough shape of a trip, not an accounting one — but never down to
 *  a "0 items" that would read as nothing scanned. */
function describeItemsPerTrip(itemsPerTrip: number): string {
	if (itemsPerTrip < 1) return "<1 item";
	const rounded = Math.round(itemsPerTrip);
	return `${rounded} ${rounded === 1 ? "item" : "items"}`;
}
