import type { ReactNode } from "react";
import { Combobox } from "~/components/ui/combobox";
import { Panel } from "~/components/ui/panel";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { fromDateInputValue, toDateInputValue } from "~/lib/receipt-draft";
import { KNOWN_CHAIN_NAMES } from "~/lib/store-chain";

/**
 * The "Lines add up to" read-only field and its badge. Fed as a prop rather than
 * computed here: the route runs the live `total` reconciliation oracle
 * (`reconcileDraft`) and passes the result. `null` hides the field.
 *
 * `warning` is the unresolved gap; `neutral` is a gap the reviewer has dismissed
 * or one that cannot be judged yet (no total entered).
 */
export interface LinesSum {
	/** Pre-formatted, e.g. `68,14 €`. */
	text: string;
	badge: { label: string; tone: "success" | "warning" | "neutral" };
}

interface ReviewDetailsPanelProps {
	store: ExtractedReceipt["store"];
	/** ISO 8601 string; the date input sees only its `YYYY-MM-DD` prefix. */
	transactionDate: string;
	currency: string;
	/** Raw text of the total field, which may not parse mid-typing. */
	totalPaidInput: string;
	/** How many item rows sit below — shown next to the lines sum. */
	itemCount: number;
	linesSum: LinesSum | null;
	/** Rings the total field when the `total` oracle reports an unresolved gap. */
	totalPaidWarning?: boolean;
	/** Extra hint under the total field, e.g. when it disagrees with the lines. */
	totalFieldHint?: string;
	/** The reconciliation cue, rendered inside the panel below the fields. */
	cue?: ReactNode;
	/** The date-plausibility cue, rendered full-width right after the Date/Currency row. */
	dateCue?: ReactNode;
	onStoreChange: (field: "name" | "address", value: string) => void;
	onTransactionDateChange: (isoDate: string) => void;
	onTotalPaidChange: (value: string) => void;
	onTotalPaidBlur: () => void;
}

/**
 * The store and receipt-summary fields, merged into one `Panel` at `input-sm`
 * density — the design collapses today's two `card` sections into a single
 * two-column grid.
 */
export function ReviewDetailsPanel({
	store,
	transactionDate,
	currency,
	totalPaidInput,
	itemCount,
	linesSum,
	totalPaidWarning,
	totalFieldHint,
	cue,
	dateCue,
	onStoreChange,
	onTransactionDateChange,
	onTotalPaidChange,
	onTotalPaidBlur,
}: ReviewDetailsPanelProps) {
	return (
		<Panel title="Receipt details">
			<div className="grid grid-cols-1 gap-4 px-5 py-5 sm:grid-cols-2">
				<label
					className="form-control flex flex-col gap-2 sm:col-span-2"
					htmlFor="store-name"
				>
					<span className="text-sm font-medium text-base-content/70">
						Store
					</span>
					{/* Suggestions are the chain names the "Spend by chain" map
					    already folds — a nudge toward an existing spelling without
					    locking the field (it stays free text; markets and corner
					    shops are not listed). */}
					<Combobox
						id="store-name"
						value={store.name}
						options={KNOWN_CHAIN_NAMES}
						onChange={(value) => onStoreChange("name", value)}
						required
					/>
				</label>

				<label className="form-control flex flex-col gap-2 sm:col-span-2">
					<span className="text-sm font-medium text-base-content/70">
						Address (optional)
					</span>
					<input
						id="store-address"
						type="text"
						className="input input-bordered input-sm w-full"
						value={store.address ?? ""}
						onChange={(e) => onStoreChange("address", e.target.value)}
					/>
				</label>

				<label className="form-control flex flex-col gap-2">
					<span className="text-sm font-medium text-base-content/70">Date</span>
					<input
						id="transaction-date"
						type="date"
						className="input input-bordered input-sm w-full"
						value={toDateInputValue(transactionDate)}
						onChange={(e) =>
							onTransactionDateChange(fromDateInputValue(e.target.value))
						}
						required
					/>
				</label>

				<div className="flex flex-col gap-2">
					<span className="flex items-center gap-2 text-sm font-medium text-base-content/70">
						Currency
						<span className="badge badge-ghost badge-xs">Read-only</span>
					</span>
					{/* Read-only. There is no draft setter for currency and multi-currency
					    is not a feature — an editable select would invent one. */}
					<div className="flex h-8 items-center rounded-field border border-hairline bg-base-200/50 px-3">
						<span className="font-mono text-sm">{currency}</span>
					</div>
					<span className="text-xs text-base-content/70">
						Read from the photo
					</span>
				</div>

				{dateCue && <div className="sm:col-span-2">{dateCue}</div>}

				<label className="form-control flex flex-col gap-2">
					<span className="text-sm font-medium text-base-content/70">
						Total paid ({currency === "EUR" ? "€" : currency})
					</span>
					<input
						id="total-paid"
						type="number"
						min={0}
						step={0.01}
						className={`input input-sm w-full font-mono ${
							totalPaidWarning ? "input-warning" : "input-bordered"
						}`}
						value={totalPaidInput}
						onChange={(e) => onTotalPaidChange(e.target.value)}
						onBlur={onTotalPaidBlur}
						aria-invalid={totalPaidWarning}
						required
					/>
					{totalFieldHint && (
						<span className="text-xs text-base-content/70">
							{totalFieldHint}
						</span>
					)}
				</label>

				{linesSum && (
					<div className="flex flex-col gap-2">
						<span className="flex items-center gap-2 text-sm font-medium text-base-content/70">
							Lines add up to
							<span className="badge badge-ghost badge-xs">Read-only</span>
						</span>
						<div
							className={`flex h-8 items-center justify-between gap-2 rounded-field border px-3 ${
								linesSum.badge.tone === "warning"
									? "border-warning bg-warning/10"
									: "border-hairline bg-base-200/50"
							}`}
						>
							<span className="font-mono text-sm">{linesSum.text}</span>
							<span
								className={`badge badge-sm shrink-0 whitespace-nowrap ${
									{
										success: "badge-success",
										warning: "badge-warning",
										neutral: "badge-ghost",
									}[linesSum.badge.tone]
								}`}
							>
								{linesSum.badge.label}
							</span>
						</div>
						<span className="text-xs text-base-content/70">
							Calculated from the {itemCount}{" "}
							{itemCount === 1 ? "line" : "lines"} below
						</span>
					</div>
				)}
			</div>

			{cue && <div className="px-5 pb-5">{cue}</div>}
		</Panel>
	);
}
