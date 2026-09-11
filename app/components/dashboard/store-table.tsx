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
 * From `lg` the table is `table-fixed` so its bar lines up with "By subcategory"
 * directly above it: the store column is exactly as wide as that list's glyph +
 * name columns and their gaps (1.75 + 0.75 + 15 + 0.75 = 18.25rem, inside the
 * same `px-4` body), so both bars start at one x. The bar then runs right up to
 * the figures rather than stopping short of them. Its right end sits further in
 * than the list's, because this row carries four figures and that one two.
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
			<table className="w-full text-sm lg:table-fixed">
				{/* The panel's own heading is adjacent visible text, but a reader
				 * landing on the table itself gets nothing from it. */}
				<caption className="sr-only">Spending by store</caption>
				<thead>
					<tr className="border-hairline border-b text-base-content/70">
						{/* Below `lg` there is no bar, so the name column takes the slack
						 * and the figures pack to the right; from `lg` it is pinned to the
						 * subcategory list's leading width — see the component comment. */}
						<th
							scope="col"
							className="w-full py-1.5 pr-2 text-left font-medium sm:pr-3 lg:w-73"
						>
							Store
						</th>
						{/* The bar column: no width of its own, so from `lg` it takes
						 * whatever the fixed columns leave. Its header is empty — the bar
						 * restates `Spent`. */}
						<th scope="col" className="hidden lg:table-cell" />
						<th
							scope="col"
							className="py-1.5 pl-1.5 text-right font-medium sm:pl-3 lg:w-26"
						>
							Spent
						</th>
						<th
							scope="col"
							className="py-1.5 pl-1.5 text-right font-medium sm:pl-3 lg:w-14"
						>
							Trips
						</th>
						<th
							scope="col"
							className="whitespace-nowrap py-1.5 pl-1.5 text-right font-medium sm:pl-4 lg:w-30"
						>
							Per trip
						</th>
						<th
							scope="col"
							className="hidden py-1.5 pl-4 text-right font-medium sm:table-cell lg:w-18"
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
								// The store name reads like a subcategory name above it — the
								// 16px list-row rung — and is set semibold, since it is the
								// row's only label. The grouped tail stays regular so it keeps
								// receding. 14px on a phone, where the name column is 5rem.
								// The space before `${` matters: Tailwind's scanner does not
								// see a class glued to an interpolation (`sm:text-base${`), so
								// it silently emitted no rule for it.
								className={`py-2 pr-2 text-left text-sm sm:pr-3 sm:text-base ${
									row.grouped
										? "font-normal text-base-content/70 italic"
										: "font-semibold"
								}`}
							>
								{/* 5rem on a phone: figures stay on the 14px rung, so the room
								 * for them has to come out of the name. */}
								<span className="block max-w-20 truncate sm:max-w-56 lg:max-w-60">
									{row.name}
								</span>
								{describeShops(row) && (
									<span className="block text-base-content/70 text-xs">
										{describeShops(row)}
									</span>
								)}
							</th>
							<td className="hidden pr-3 lg:table-cell">
								<MetricBar
									fraction={maxCents > 0 ? row.totalCents / maxCents : 0}
									tone={row.grouped ? "muted" : "primary"}
								/>
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right font-mono tabular-nums sm:pl-3">
								{formatCurrency(row.totalCents)}
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right font-mono text-base-content/70 tabular-nums sm:pl-3">
								{row.receiptCount}
							</td>
							<td className="whitespace-nowrap py-2 pl-1.5 text-right sm:pl-4">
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
