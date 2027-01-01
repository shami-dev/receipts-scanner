/**
 * Bottle/can deposits, kept apart from a receipt's items.
 *
 * Pass 1 marks a deposit charge (positive) and a deposit refund voucher such
 * as `VALE REEMBOLSO DEPOSITOS -0,10` (negative) with `isDeposit`. Neither is
 * an item: not food, not spend on a product, and a refund is a negative price
 * the item rows can't hold. So the lines are folded into one signed amount on
 * the receipt (`receipts.deposit_cents`), and the totals read
 * `Items − Discounts + Deposits = Total paid`.
 *
 * Client-safe: the review draft runs the same split over a pending row written
 * before ingest did it (`createReceiptDraft`).
 */

import { formatCurrency } from "~/lib/format";

type MaybeDepositLine = {
	/** Present only when true — see `canonicalLineSchema`. */
	isDeposit?: true;
	totalPriceCents: number;
};

/**
 * The receipt's lines without its deposit lines, and those lines' net sum in
 * cents (signed: charges add, refunds subtract). Order is kept.
 */
export function splitDepositLines<Line extends MaybeDepositLine>(
	lines: readonly Line[],
): { items: Line[]; depositCents: number } {
	const items: Line[] = [];
	let depositCents = 0;
	for (const line of lines) {
		if (line.isDeposit === true) depositCents += line.totalPriceCents;
		else items.push(line);
	}
	return { items, depositCents };
}

/**
 * "+€0.30" for a charge, "−€0.10" for a refund — the sign always printed, so
 * the Bottle deposits row reads as added to or taken off the items.
 */
export function formatDeposit(cents: number, currency: string): string {
	const sign = cents < 0 ? "−" : "+";
	return `${sign}${formatCurrency(Math.abs(cents), currency)}`;
}
