import { type ReactNode, useEffect, useState } from "react";
import { CaretDownIcon } from "~/components/icons";
import { ReceiptSummary } from "~/components/review/receipt-summary";
import { Combobox } from "~/components/ui/combobox";
import { Panel } from "~/components/ui/panel";
import { formatCurrency } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	fromDateInputValue,
	toDateInputValue,
	VALID_DEPOSIT_INPUT,
	VALID_DISCOUNT_INPUT,
} from "~/lib/receipt-draft";
import {
	type SummaryDateStatus,
	transactionDateInputBounds,
} from "~/lib/review-date-plausibility";
import type { TotalsStatus } from "~/lib/review-reconciliation";
import { KNOWN_CHAIN_NAMES } from "~/lib/store-chain";

interface ReviewDetailsPanelProps {
	store: ExtractedReceipt["store"];
	/** ISO 8601 string; the date input sees only its `YYYY-MM-DD` prefix. */
	transactionDate: string;
	currency: string;
	/** Raw text of the total field, which may not parse mid-typing. */
	totalPaidInput: string;
	/**
	 * The lines-versus-total verdict, shown as a badge in the collapsed
	 * summary. The full check (sums and actions) lives in the Items footer
	 * (`ReviewTotalsFooter`); a gap the reviewer has marked correct shows no
	 * badge here, since the flag is already answered.
	 */
	totalsStatus: TotalsStatus;
	/** Rings the total field when the `total` oracle reports an unresolved gap. */
	totalPaidWarning?: boolean;
	/** Extra hint under the total field, e.g. when it disagrees with the lines. */
	totalFieldHint?: string;
	/** Raw text of the Deposits field: blank for none, negative for a refund. */
	depositInput: string;
	/**
	 * Raw text of the Receipt discount field, or `undefined` to leave the
	 * field out — it shows only when the scan read a whole-receipt discount
	 * (`ReceiptDraft.basketDiscountInput`).
	 */
	basketDiscountInput?: string;
	/** The date-plausibility cue, rendered full-width right after the Date/Currency row. */
	dateCue?: ReactNode;
	/** The same cue's verdict for the summary's date (`summaryDateStatus`). */
	dateStatus: SummaryDateStatus;
	onStoreChange: (field: "name" | "address", value: string) => void;
	onTransactionDateChange: (isoDate: string) => void;
	onTotalPaidChange: (value: string) => void;
	onTotalPaidBlur: () => void;
	onDepositChange: (value: string) => void;
	onDepositBlur: () => void;
	onBasketDiscountChange: (value: string) => void;
	onBasketDiscountBlur: () => void;
}

/** A total the number input accepts: non-negative, at most two decimals. */
const VALID_TOTAL = /^\d+(\.\d{1,2})?$/;

/**
 * The store and receipt-summary fields, merged into one `Panel` at `input-sm`
 * density — the design collapses today's two `card` sections into a single
 * two-column grid.
 *
 * Collapsed by default to a one-glance summary (`ReceiptSummary`, shared with
 * the read-only receipt page) — store, address, date, then the total with the
 * totals badge beside it — and no "·" separators to parse. No item count: the
 * Items panel's own "Items · N" title already says it. The summary opens the
 * fields, and keeps a `bg-wash` while they're open, same as an item row.
 *
 * The fields stay mounted while collapsed so the draft and combobox state
 * survive, which is only safe while they are valid — a hidden invalid input
 * would block Save with no visible message. So the panel opens itself, and
 * won't collapse, while a required field is blank or malformed, and stays
 * open once a date cue has appeared.
 */
export function ReviewDetailsPanel({
	store,
	transactionDate,
	currency,
	totalPaidInput,
	totalsStatus,
	totalPaidWarning,
	totalFieldHint,
	depositInput,
	basketDiscountInput,
	dateCue,
	dateStatus,
	onStoreChange,
	onTransactionDateChange,
	onTotalPaidChange,
	onTotalPaidBlur,
	onDepositChange,
	onDepositBlur,
	onBasketDiscountChange,
	onBasketDiscountBlur,
}: ReviewDetailsPanelProps) {
	const dateBounds = transactionDateInputBounds();
	const fieldsValid =
		store.name.trim() !== "" &&
		toDateInputValue(transactionDate) !== "" &&
		VALID_TOTAL.test(totalPaidInput.trim()) &&
		VALID_DEPOSIT_INPUT.test(depositInput.trim()) &&
		VALID_DISCOUNT_INPUT.test((basketDiscountInput ?? "").trim());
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

	return (
		<Panel>
			<button
				type="button"
				aria-expanded={open}
				aria-controls="receipt-details-fields"
				disabled={mustOpen}
				onClick={() => setOpen((v) => !v)}
				className={`focus-ring-inset flex w-full cursor-pointer items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-wash disabled:cursor-default ${
					open && !mustOpen ? "bg-wash" : "disabled:hover:bg-transparent"
				}`}
			>
				<ReceiptSummary
					storeName={store.name}
					address={store.address}
					transactionDate={transactionDate}
					dateStatus={dateStatus}
					totalText={totalText}
					totalsStatus={totalsStatus}
					currency={currency}
				/>
				{!mustOpen && (
					<CaretDownIcon
						aria-hidden="true"
						className={`mt-1 h-4 w-4 shrink-0 text-base-content/70 transition-transform duration-250 ease-in-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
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
						min={dateBounds.min}
						max={dateBounds.max}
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
					    is not a feature — an editable select would invent one. The
					    inputs' own 20% border, with a `bg-wash` fill for "not
					    editable": `bg-base-200/50` sat darker than night's panel
					    and vanished, since night's base-200 is below its base-100. */}
					<div className="flex h-8 items-center rounded-field border border-base-content/20 bg-wash px-3">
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

				{/* One amount for every bottle/can deposit on the receipt, kept
				    out of the items: a charge is positive, a refund voucher
				    negative. Part of what Total paid covers, so the Items
				    footer counts it on the way there. No `inputMode="decimal"`:
				    the iPhone's decimal pad has no minus key, and a refund needs
				    one. */}
				<label className="form-control flex flex-col gap-2">
					<span className="text-sm font-medium text-base-content/70">
						Deposits ({currency === "EUR" ? "€" : currency}, optional)
					</span>
					<input
						id="deposit"
						type="text"
						autoComplete="off"
						placeholder="0.00"
						className="input input-bordered input-sm w-full font-mono"
						value={depositInput}
						// A pasted "−0,10" carries a typographic minus.
						onChange={(e) =>
							onDepositChange(
								e.target.value.replace(",", ".").replace("\u2212", "-"),
							)
						}
						onBlur={onDepositBlur}
					/>
				</label>

				{/* A discount on the whole receipt rather than on one item —
				    and, as often as not, store-card balance spent at the till
				    that the scan read as one. Only on receipts where the scan
				    read such a discount, so a misread one can be corrected or
				    cleared; blank means none. */}
				{basketDiscountInput !== undefined && (
					<label className="form-control flex flex-col gap-2">
						<span className="text-sm font-medium text-base-content/70">
							Receipt discount ({currency === "EUR" ? "€" : currency}, optional)
						</span>
						<input
							id="receipt-discount"
							type="text"
							inputMode="decimal"
							autoComplete="off"
							placeholder="0.00"
							className={`input input-sm w-full font-mono ${
								VALID_DISCOUNT_INPUT.test(basketDiscountInput.trim())
									? "input-bordered"
									: "input-warning"
							}`}
							value={basketDiscountInput}
							onChange={(e) =>
								onBasketDiscountChange(e.target.value.replace(",", "."))
							}
							onBlur={onBasketDiscountBlur}
							aria-describedby="receipt-discount-hint"
						/>
						<span
							id="receipt-discount-hint"
							className="text-xs text-pretty text-base-content/70"
						>
							Store-card balance used to pay isn't a discount. Clear it if
							that's what this is.
						</span>
					</label>
				)}
			</div>
		</Panel>
	);
}
