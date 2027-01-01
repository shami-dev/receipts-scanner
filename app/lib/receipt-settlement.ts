/**
 * Settles which printed amounts a receipt really took off, by its own sum.
 *
 * Two printed amounts look alike and mean opposite things:
 *
 * - **A saving under an item.** Lidl and Pingo Doce print the full price and
 *   take the discount off it. Continente prints the price already reduced and
 *   only reports the saving (`DESCONTO DIRETO`, `POUPANCA`), so taking it off
 *   again makes the item too cheap.
 * - **An amount between the subtotal and the total.** A discount on the whole
 *   receipt, or card balance (`Desconto Cartao Utilizado`). The model reads
 *   balance as payment, with the total before it. Here it ends up a discount
 *   as well: see {@link lessBalance}.
 *
 * The prompt asks the model to tell them apart (`extract.v3.md`, "Discounts"
 * and "Card balance"). This is the check behind it. A reading that adds up
 * is kept, unless one amount was filed as both card balance and a discount,
 * and only then is the balance taken off. One that doesn't is tried again with the amounts in doubt left
 * out, and the first version that adds up replaces it. No store is named: a
 * real discount, read correctly, only adds up with it taken off.
 *
 * Adding up is strong evidence, not proof, and it fails in two known ways:
 *
 * - Card balance filed only as `basketDiscountCents`, with the total before it,
 *   loses its discount: it reads like a savings summary. The model has a field
 *   of its own to put it in, which prevents that.
 * - A second misreading of exactly the discount's size — the total read from a
 *   subtotal above the discounts, or a missed line — makes a real discount
 *   look like one never taken off, and review then shows no gap. None of the
 *   838 readings stored by the bench came out worse, so it is accepted.
 *
 * The app runs this between the model's answer and everything else. The bench
 * doesn't: it scores what the model itself read, and the raw answer is what
 * `receipt_extractions` keeps.
 */

import {
	type CanonicalLine,
	type CanonicalReceipt,
	toReconciliationReceipt,
} from "./extraction-schema";
import { reconcileReceipt } from "./reconciliation";

/** Whether the lines, less any basket discount, come to the total paid. */
function addsUp(receipt: CanonicalReceipt): boolean {
	return !reconcileReceipt(toReconciliationReceipt(receipt)).failures.some(
		(failure) => failure.oracle === "total",
	);
}

function lineDiscounts(receipt: CanonicalReceipt): number {
	return receipt.items.reduce((sum, item) => sum + item.discountCents, 0);
}

/**
 * A line with no discount has no card discount either. The model can note one
 * it was told not to subtract, and price history would add it to the price.
 */
function withoutStrayCardDiscount(line: CanonicalLine): CanonicalLine {
	if (line.discountCents !== 0 || line.loyaltyDiscountCents === undefined) {
		return line;
	}
	const { loyaltyDiscountCents, ...rest } = line;
	return rest;
}

/**
 * The line at its printed price, with nothing taken off. The unit price is
 * kept when it multiplies to that price, and worked out again when it was read
 * net of the discount — `toNetLine` trusts it on a line with no discount.
 */
function atPrintedPrice(line: CanonicalLine): CanonicalLine {
	if (line.discountCents === 0) return line;
	const { loyaltyDiscountCents, discountPercent, ...rest } = line;
	const { quantity, unitPriceCents, grossPriceCents } = line;
	const unitFits =
		unitPriceCents === null ||
		Math.abs((quantity ?? 1) * unitPriceCents - grossPriceCents) < 1;
	return {
		...rest,
		discountCents: 0,
		totalPriceCents: grossPriceCents,
		unitPriceCents: unitFits
			? unitPriceCents
			: Math.round(
					quantity !== null && quantity > 0
						? grossPriceCents / quantity
						: grossPriceCents,
				),
	};
}

/**
 * Clears a discount noted beside a price it was never taken off: the line's
 * total is still its printed price. Asked only of a receipt that adds up, so
 * the total is the side to believe. Left in place, the discount would be
 * subtracted later by price history, which works from gross minus discount.
 */
function clearUntakenDiscount(line: CanonicalLine): CanonicalLine {
	return line.totalPriceCents === line.grossPriceCents
		? atPrintedPrice(line)
		: line;
}

/**
 * The versions of a reading worth trying, the likeliest first — which is the
 * reading as it stands, except when one printed amount was filed twice, as
 * both card balance and a discount.
 *
 * Otherwise line discounts are the last thing given up. A savings total also filed as a
 * basket discount leaves two ways to add up, and the one to believe is the one
 * that keeps what was read under each item.
 */
function* readings(receipt: CanonicalReceipt): Generator<CanonicalReceipt> {
	// The prompt asks for a positive number; a minus sign means the same.
	const balance = Math.abs(receipt.cardBalanceUsedCents ?? 0);
	const basket = receipt.basketDiscountCents;

	const baskets = basket ? [basket, undefined] : [basket];
	if (balance > 0 && basket === balance) baskets.reverse();

	const totals = [receipt.totalPaidCents];
	if (balance > 0) totals.push(receipt.totalPaidCents + balance);

	const lines = [receipt.items];
	if (receipt.items.some((item) => item.discountCents !== 0)) {
		lines.push(receipt.items.map(atPrintedPrice));
		if (balance > 0 && lineDiscounts(receipt) === balance) lines.reverse();
	}

	for (const items of lines) {
		for (const basketDiscountCents of baskets) {
			for (const totalPaidCents of totals) {
				yield { ...receipt, basketDiscountCents, totalPaidCents, items };
			}
		}
	}
}

/**
 * A savings total on a receipt that took nothing off was only reported, so it
 * moves to the field no oracle checks against the line discounts.
 */
function fileSavings(
	receipt: CanonicalReceipt,
	readDiscountCents: number,
): CanonicalReceipt {
	if (lineDiscounts(receipt) !== 0 || receipt.basketDiscountCents) {
		return receipt;
	}
	const { totalSavingsCents, loyaltySavingsCents, ...rest } = receipt;
	const reported =
		receipt.reportedSavingsCents || totalSavingsCents || readDiscountCents;
	return reported > 0 ? { ...rest, reportedSavingsCents: reported } : receipt;
}

/**
 * Takes card balance off the total, as a discount on the whole receipt.
 *
 * What a store gives back on its card was never the user's own money, so
 * spending it isn't spending. Money they loaded onto the card is, and isn't in
 * here: the till prints that below the total, as the way it was paid.
 */
function lessBalance(receipt: CanonicalReceipt): CanonicalReceipt {
	const balance = Math.abs(receipt.cardBalanceUsedCents ?? 0);
	// More than the total is a misreading, and review shows the receipt as it is.
	if (balance === 0 || balance > receipt.totalPaidCents) return receipt;
	return {
		...receipt,
		totalPaidCents: receipt.totalPaidCents - balance,
		basketDiscountCents: (receipt.basketDiscountCents ?? 0) + balance,
	};
}

/**
 * What a settled receipt charged, however it was paid. 0 is a coupon or a
 * basket that was given away, and not one that card balance covered.
 */
export const chargedCents = (receipt: CanonicalReceipt): number =>
	receipt.totalPaidCents + Math.abs(receipt.cardBalanceUsedCents ?? 0);

/**
 * The reading that adds up, or the receipt untouched when none does — a gap
 * nothing here explains is for review to show, not for this to guess at.
 */
export function settleReceipt(read: CanonicalReceipt): CanonicalReceipt {
	const receipt = { ...read, items: read.items.map(withoutStrayCardDiscount) };
	for (const reading of readings(receipt)) {
		if (!addsUp(reading)) continue;
		return lessBalance(
			fileSavings(
				{ ...reading, items: reading.items.map(clearUntakenDiscount) },
				lineDiscounts(receipt),
			),
		);
	}
	return lessBalance(receipt);
}
