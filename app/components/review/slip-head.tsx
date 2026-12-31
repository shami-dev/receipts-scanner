import type { KeyboardEvent } from "react";
import { CheckLine, DownLine } from "~/components/line-icons";
import {
	Cell,
	CellNote,
	enterCloses,
	TextCell,
} from "~/components/review/cell";
import { Combobox } from "~/components/ui/combobox";
import type { ReceiptDraftActions } from "~/hooks/use-receipt-draft";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { toDecimalText } from "~/lib/item-row";
import {
	fromDateInputValue,
	type ReceiptDraft,
	toDateInputValue,
	VALID_DEPOSIT_INPUT,
	VALID_DISCOUNT_INPUT,
} from "~/lib/receipt-draft";
import { transactionDateInputBounds } from "~/lib/review-date-plausibility";
import type { TotalsStatus } from "~/lib/review-reconciliation";
import { KNOWN_CHAIN_NAMES } from "~/lib/store-chain";
import { displayStoreName } from "~/lib/store-name";
import { gapLabel } from "~/lib/to-review-rows";

export const DATE_FIELD_ID = "transaction-date";

/**
 * The top of the open receipt: the store, the day and what was paid, over the
 * fields for them, which open in place like an item's.
 */
export function SlipHead({
	draft,
	actions,
	totals,
	problem,
	isOpen,
	onToggle,
	onDone,
}: {
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	totals: TotalsStatus;
	/** What keeps the receipt from being saved, if it is up here. */
	problem: string | null;
	isOpen: boolean;
	onToggle: () => void;
	onDone: () => void;
}) {
	const { store, transactionDate, totalPaidCents, currency } = draft;
	return (
		<div
			className="slip-row"
			data-open={isOpen || undefined}
			data-tone={problem ? "stop" : undefined}
		>
			<button
				type="button"
				data-face
				data-head
				aria-expanded={isOpen}
				aria-controls="receipt-details"
				onClick={onToggle}
				className="row-face focus-ring-inset cursor-pointer"
			>
				<span className="font-semibold text-lg leading-6">
					{displayStoreName(store.name.trim()) || "Which store?"}
				</span>
				<span className="printed text-[1.375rem] leading-6">
					{totals.kind === "no-total"
						? "–"
						: formatCurrency(totalPaidCents, currency)}
				</span>
				<span className="row-under">
					<span>{formatReceiptDate(transactionDate)}</span>
					<TotalsWord status={totals} currency={currency} />
				</span>
				<DownLine className="row-arrow" />
			</button>
			{problem && (
				<p className="px-2 pb-2 text-pretty font-semibold">{problem}</p>
			)}
			{isOpen && <HeadFields draft={draft} actions={actions} onDone={onDone} />}
		</div>
	);
}

/** "Totals match", or by how much they don't. */
function TotalsWord({
	status,
	currency,
}: {
	status: TotalsStatus;
	currency: string;
}) {
	const look =
		"inline-flex items-center gap-1 whitespace-nowrap font-sans tracking-normal [word-spacing:normal]";
	switch (status.kind) {
		case "match":
			return (
				<span className={look}>
					<CheckLine className="size-4" />
					Totals match
				</span>
			);
		case "no-total":
			return <span className={look}>No total yet</span>;
		case "gap":
			return (
				<span className={`${look} font-semibold text-ink`}>
					<span aria-hidden className="bang">
						!
					</span>
					{gapLabel(status.gapCents, currency)}
				</span>
			);
		case "dismissed":
			return (
				<span className={look}>{gapLabel(status.gapCents, currency)}</span>
			);
	}
}

function HeadFields({
	draft,
	actions,
	onDone,
}: {
	draft: ReceiptDraft;
	actions: ReceiptDraftActions;
	onDone: () => void;
}) {
	const { store, transactionDate, currency, basketDiscountInput } = draft;
	const bounds = transactionDateInputBounds();
	const sign = currency === "EUR" ? "€" : currency;
	const hasDiscount = basketDiscountInput !== undefined;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Enter in one of its fields closes it, like the button at its foot
		<div
			id="receipt-details"
			className="cells"
			onKeyDown={(event: KeyboardEvent) => enterCloses(event, onDone)}
		>
			<Cell label="Store" htmlFor="store-name" isWide>
				{/* The chains it knows are a nudge towards one spelling. Markets and
				 * corner stores are typed freely. */}
				<Combobox
					id="store-name"
					isCell
					value={store.name}
					options={KNOWN_CHAIN_NAMES}
					onChange={(name) => actions.setStoreField("name", name)}
					required
				/>
			</Cell>
			<TextCell
				id="store-address"
				label="Address"
				isWide
				placeholder="None"
				value={store.address ?? ""}
				onChange={(address) => actions.setStoreField("address", address)}
			/>
			<TextCell
				id={DATE_FIELD_ID}
				label="Date"
				type="date"
				isFigures
				min={bounds.min}
				max={bounds.max}
				value={toDateInputValue(transactionDate)}
				onChange={(day) => actions.setTransactionDate(fromDateInputValue(day))}
			/>
			<TextCell
				id="total-paid"
				label={`Total paid, ${sign}`}
				isFigures
				inputMode="decimal"
				value={draft.totalPaidInput}
				onChange={(text) => actions.setTotalPaidInput(toDecimalText(text))}
				onBlur={actions.commitTotalPaidInput}
			/>
			{/* One amount for every bottle and can deposit, kept out of the items:
			 * charged is positive, a refund negative. No decimal pad here, as the
			 * iPhone's has no minus. */}
			<TextCell
				id="deposit"
				label={`Deposits, ${sign}`}
				isFigures
				isWide={!hasDiscount}
				placeholder="None"
				value={draft.depositInput}
				aria-invalid={
					!VALID_DEPOSIT_INPUT.test(draft.depositInput.trim()) || undefined
				}
				// A pasted "−0,10" carries a typographic minus.
				onChange={(text) =>
					actions.setDepositInput(toDecimalText(text).replace("\u2212", "-"))
				}
				onBlur={actions.commitDepositInput}
			/>
			{/* Only on receipts the scan read one from, so a misread one can be
			 * corrected or cleared: as often as not it was money on the store card. */}
			{hasDiscount && (
				<>
					<TextCell
						id="receipt-discount"
						label={`Discount, ${sign}`}
						isFigures
						inputMode="decimal"
						placeholder="None"
						value={basketDiscountInput}
						aria-invalid={
							!VALID_DISCOUNT_INPUT.test(basketDiscountInput.trim()) ||
							undefined
						}
						aria-describedby="receipt-discount-note"
						onChange={(text) =>
							actions.setBasketDiscountInput(toDecimalText(text))
						}
						onBlur={actions.commitBasketDiscountInput}
					/>
					<CellNote id="receipt-discount-note">
						Money on a store card isn't a discount. If you paid with it, clear
						the discount.
					</CellNote>
				</>
			)}
			<button
				type="button"
				className="slip-done col-span-full cursor-pointer"
				onClick={onDone}
			>
				Done
			</button>
		</div>
	);
}
