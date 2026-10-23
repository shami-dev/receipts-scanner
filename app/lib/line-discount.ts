/**
 * How a line's discount reads on screen — the item rows, the review fields
 * and the totals footer all draw it from here, so a free item reads the same
 * before and after it was saved.
 *
 * A line holds `grossPriceCents − discountCents = totalPriceCents`, and
 * `totalPriceCents` is the net, paid amount everything else adds up. The
 * gross shown is derived as `total + discount` rather than read from
 * `grossPriceCents`, so what the screen prints always adds up even on a line
 * the model decomposed inconsistently (the `vat-class` oracle's business, not
 * the reader's).
 *
 * Only a positive basket discount counts as one (`reconcileDraft`). A
 * negative one is a misread with no row to explain it, so Items then reads
 * that much above the paper, while Items − Discounts still equals the lines'
 * net sum.
 */

import { formatCurrency } from "~/lib/format";

type DiscountedLine = {
	/** Optional for a review row written before the decomposition existed. */
	discountCents?: number;
};

/**
 * The amount taken off a line, or 0. A negative discount — a misread, or a
 * surcharge the schema has no field for — is not shown as one.
 */
export function lineDiscountCents(line: DiscountedLine): number {
	return Math.max(0, line.discountCents ?? 0);
}

export interface LinePriceText {
	/** The paid amount, e.g. "€0.80", or "Free" when the discount took it all. */
	priceText: string;
	/**
	 * "€0.40 off"; absent with no discount. Only the amount: the price before
	 * it would double the price column's width and squeeze the item's name on
	 * a phone. The footer's Items and Discounts rows, and the hint under the
	 * open row's total field, carry the rest.
	 */
	discountText?: string;
}

/** A line's price as the summaries print it. */
export function formatLinePrice(
	totalCents: number,
	discountCents: number,
	currency: string,
): LinePriceText {
	const money = (cents: number) => formatCurrency(cents, currency);
	if (discountCents <= 0) return { priceText: money(totalCents) };
	return {
		priceText: totalCents === 0 ? "Free" : money(totalCents),
		discountText: `${money(discountCents)} off`,
	};
}

/**
 * The hint under a discounted line's total field, e.g. "€1.20 before a €0.40
 * discount". It follows the total as it is edited, since the discount stays
 * (`setPriceCents`). A misread discount is cleared by typing a unit price.
 */
export function lineDiscountHint(
	totalCents: number,
	discountCents: number,
	currency: string,
): string | undefined {
	if (discountCents <= 0) return undefined;
	const money = (cents: number) => formatCurrency(cents, currency);
	return `${money(totalCents + discountCents)} before a ${money(discountCents)} discount`;
}
