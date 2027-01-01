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
 *   balance apart, with the total before it. Here it ends up a discount as
 *   well: see {@link lessBalance}.
 *
 * The prompt asks the model to tell them apart (`extract.v4.md`, "Discounts"
 * and "Card balance"). This is the check behind it. A reading that adds up
 * is kept, unless one amount was filed as both card balance and a discount,
 * and only then is the balance taken off. One that doesn't is tried again with the amounts in doubt left
 * out, and the first version that adds up replaces it. No store is named: a
 * real discount, read correctly, only adds up with it taken off.
 *
 * Adding up is strong evidence, not proof, and it fails in three known ways:
 *
 * - Card balance filed only as `basketDiscountCents`, with the total before it,
 *   loses its discount: it reads like a savings summary. The model has a field
 *   of its own to put it in, which prevents that.
 * - A second misreading of exactly the discount's size — the total read from a
 *   subtotal above the discounts, or a missed line — makes a real discount
 *   look like one never taken off, and review then shows no gap. None of the
 *   838 readings stored by the bench came out worse, so it is accepted.
 * - Whether card balance came off rests on the printed total to pay
 *   (`amountDueCents`). Missing or read from the subtotal, it leaves money
 *   given back counted as spending. Read from a line below it, it can hide
 *   spending. Both add up, so review shows no gap.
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
 * spending it isn't spending. Money they loaded onto the card is. The till
 * prints that below the total to pay, as the way it was paid (`Cartao
 * Cliente`), and the model can take the one for the other. The arithmetic of
 * the items can't tell them apart, but `dueCents`, the printed total to pay,
 * can: only balance that came off makes it lower than the total before it.
 *
 * So what comes off is the difference between the two, and only when the
 * balance read fits it. It also fits as the whole amount due, or the whole
 * total: a receipt can print both kinds, and then the model may have picked the
 * payment, or added the two up.
 */
function lessBalance(
	receipt: CanonicalReceipt,
	dueCents: number,
): CanonicalReceipt {
	const { cardBalanceUsedCents, ...rest } = receipt;
	const balance = Math.abs(cardBalanceUsedCents ?? 0);
	if (balance === 0) return receipt;

	const total = receipt.totalPaidCents;
	const cameOff = total - dueCents;
	const isProven =
		dueCents >= 0 &&
		cameOff > 0 &&
		[cameOff, dueCents, total].includes(balance);
	if (!isProven) {
		// Unproven, it stays spending: hiding what someone paid is the worse
		// mistake. A total of 0 has nothing to hide, and there the balance is
		// what tells it from a coupon (`chargedCents`).
		return total === 0 ? receipt : rest;
	}
	return {
		...rest,
		cardBalanceUsedCents: cameOff,
		totalPaidCents: dueCents,
		basketDiscountCents: (receipt.basketDiscountCents ?? 0) + cameOff,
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
	// Without a printed total to pay, the total read stands in for it: when the
	// items only add up with the balance put back, it was read after it.
	const dueCents = read.amountDueCents ?? read.totalPaidCents;
	for (const reading of readings(receipt)) {
		if (!addsUp(reading)) continue;
		return lessBalance(
			fileSavings(
				{ ...reading, items: reading.items.map(clearUntakenDiscount) },
				lineDiscounts(receipt),
			),
			dueCents,
		);
	}
	return lessBalance(receipt, dueCents);
}
