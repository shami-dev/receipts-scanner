import { type ReactNode, useEffect, useState } from "react";
import { CaretDownIcon, CheckIcon } from "~/components/icons";
import { Badge } from "~/components/ui/badge";
import { Combobox } from "~/components/ui/combobox";
import { Panel } from "~/components/ui/panel";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { fromDateInputValue, toDateInputValue } from "~/lib/receipt-draft";
import { KNOWN_CHAIN_NAMES } from "~/lib/store-chain";

/**
 * The "Lines add up to" read-only field and its badge — `null` once the
 * reviewer has dismissed the gap ("It's correct"), since a flag they have
 * already answered is only nagging. Fed as a prop rather than
 * computed here: the route runs the live `total` reconciliation oracle
 * (`reconcileDraft`) and passes the result. `null` hides the field.
 *
 * `warning` is the unresolved gap; `neutral` is a gap the reviewer has dismissed
 * or one that cannot be judged yet (no total entered).
 */
export interface LinesSum {
	/** Pre-formatted, e.g. `€68.14`. */
	text: string;
	badge: { label: string; tone: "success" | "warning" | "neutral" } | null;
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

/** A total the number input accepts: non-negative, at most two decimals. */
const VALID_TOTAL = /^\d+(\.\d{1,2})?$/;

/**
 * The store and receipt-summary fields, merged into one `Panel` at `input-sm`
 * density — the design collapses today's two `card` sections into a single
 * two-column grid.
 *
 * Collapsed by default to a one-glance summary (store · date · total, then
 * address · currency · lines) with the lines-sum badge beside it; "Edit receipt
 * details" opens the fields. The fields stay mounted while collapsed so the
 * draft and combobox state survive, which is only safe while they are valid —
 * a hidden invalid input would block Save with no visible message. So the panel
 * opens itself, and won't collapse, while a required field is blank or
 * malformed, and stays open once a date cue has appeared.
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
	const fieldsValid =
		store.name.trim() !== "" &&
		toDateInputValue(transactionDate) !== "" &&
		VALID_TOTAL.test(totalPaidInput.trim());
	const mustOpen = !fieldsValid || Boolean(dateCue);
	const [open, setOpen] = useState(mustOpen);
	// Latch: once something needs attention the panel stays open, so fixing it
	// doesn't collapse the field the user is typing in.
	useEffect(() => {
		if (mustOpen) setOpen(true);
	}, [mustOpen]);

	const totalText = VALID_TOTAL.test(totalPaidInput.trim())
		? formatCurrency(Math.round(Number(totalPaidInput) * 100), currency)
		: "no total";
	const address = store.address?.trim();

	return (
		<Panel>
			<button
				type="button"
				aria-expanded={open}
				aria-controls="receipt-details-fields"
				disabled={mustOpen}
				onClick={() => setOpen((v) => !v)}
				className="focus-ring-inset flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-wash disabled:cursor-default disabled:hover:bg-transparent"
			>
				<span className="flex min-w-0 flex-col gap-1">
					<span className="flex flex-wrap items-baseline gap-x-2">
						<span className="break-words font-medium text-base">
							{store.name.trim() || "No store"}
						</span>
						<span aria-hidden="true" className="text-base-content/70">
							·
						</span>
						<span className="text-sm text-base-content/70">
							{formatReceiptDate(transactionDate, { weekday: undefined })}
						</span>
					</span>
					{address && (
						<span className="break-words text-sm text-base-content/70">
							{address}
						</span>
					)}
					<span className="flex flex-wrap items-center gap-x-2 text-sm">
						<span className="text-base-content/70">
							{itemCount} {itemCount === 1 ? "item" : "items"}
						</span>
						<span aria-hidden="true" className="text-base-content/70">
							·
						</span>
						<span className="font-medium">{totalText}</span>
						{linesSum?.badge && (
							<>
								<span aria-hidden="true" className="text-base-content/70">
									·
								</span>
								<Badge
									tone={linesSum.badge.tone}
									icon={
										linesSum.badge.tone === "success" && (
											<CheckIcon aria-hidden className="h-3 w-3" />
										)
									}
								>
									{linesSum.badge.tone === "success"
										? "Totals match"
										: linesSum.badge.label}
								</Badge>
							</>
						)}
					</span>
				</span>
				{!mustOpen && (
					<CaretDownIcon
						aria-hidden="true"
						className={`h-4 w-4 shrink-0 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
					/>
				)}
			</button>

			<div
				id="receipt-details-fields"
				hidden={!open}
				className="grid grid-cols-1 gap-4 border-hairline border-t px-5 py-5 sm:grid-cols-2"
			>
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
					</span>
					{/* Read-only. There is no draft setter for currency and multi-currency
					    is not a feature — an editable select would invent one. */}
					<div className="flex h-8 items-center rounded-field border border-hairline bg-base-200/50 px-3">
						<span className="font-mono text-sm">{currency}</span>
					</div>
				</div>

				{dateCue && <div className="sm:col-span-2">{dateCue}</div>}

				<label className="form-control flex flex-col gap-2">
					<span className="text-sm font-medium text-base-content/70">
						Total paid ({currency === "EUR" ? "€" : currency})
					</span>
					<input
						id="total-paid"
						type="text"
						inputMode="decimal"
						autoComplete="off"
						className={`input input-sm w-full font-mono ${
							totalPaidWarning ? "input-warning" : "input-bordered"
						}`}
						value={totalPaidInput}
						// Text, not `type="number"` — see `toDecimalText` in
						// `review-item-row.tsx`: same locale-comma problem.
						onChange={(e) =>
							onTotalPaidChange(e.target.value.replace(",", "."))
						}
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
						</span>
						<div
							className={`flex h-8 items-center justify-between gap-2 rounded-field border px-3 ${
								linesSum.badge?.tone === "warning"
									? "border-warning bg-warning/10"
									: "border-hairline bg-base-200/50"
							}`}
						>
							<span className="font-mono text-sm">{linesSum.text}</span>
						</div>
					</div>
				)}
			</div>

			{cue && <div className="px-5 pb-5">{cue}</div>}
		</Panel>
	);
}
