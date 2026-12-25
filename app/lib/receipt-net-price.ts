/**
 * Reducing a receipt's own money decomposition to the two net columns
 * `receipt_items` stores.
 *
 * The extraction contract records what the receipt prints: a gross line price
 * and the discount taken off it, with `grossPriceCents - discountCents ===
 * totalPriceCents`, plus the printed per-unit price, which is a *gross* one.
 * `receipt_items` has carried a single net `unit_price_cents` /
 * `total_price_cents` pair since the app's first migration, and nothing in the
 * dashboard reads a discount — so the decomposition is reduced here, at the
 * moment of writing, rather than being flattened earlier where the review
 * screen would lose it.
 *
 * Pure and separately tested, the way dashboard date maths lives in
 * `date-range.ts` rather than inside a query module.
 */

import type { CanonicalLine } from "./extraction-schema";

export type NetLine = {
	quantity: number;
	unitPriceCents: number;
	totalPriceCents: number;
};

type PricedLine = Pick<
	CanonicalLine,
	"quantity" | "unitPriceCents" | "totalPriceCents"
> & {
	/**
	 * Optional only to absorb a review row written before this app version
	 * existed: `pending_receipts` rows live for an hour, so a deploy can land
	 * mid-review and hand this function a line with no decomposition on it.
	 * Every freshly extracted line has one.
	 */
	discountCents?: number;
};

/**
 * The per-unit price the receipt printed, or `null` when it printed none.
 *
 * A model asked for `null` sometimes answers `0` instead. On a line that cost
 * something, that is not a price anyone charged, so it is read as unprinted
 * too — taken literally, it would be saved as a price of €0.00.
 */
export function printedUnitPriceCents(
	line: Pick<
		PricedLine,
		"unitPriceCents" | "totalPriceCents" | "discountCents"
	>,
): number | null {
	const beforeDiscountCents = line.totalPriceCents + (line.discountCents ?? 0);
	return line.unitPriceCents === 0 && beforeDiscountCents !== 0
		? null
		: line.unitPriceCents;
}

/**
 * A line's net quantity, unit price and total.
 *
 * - `quantity` is `1` when the receipt printed none. The extraction prompt
 *   forbids inventing one, so an absent quantity means "a single thing", which
 *   is what the column has always held.
 * - `unitPriceCents` is the printed per-unit price when nothing was discounted
 *   off the line — it is then already net, and exact. Once a discount applies,
 *   the printed price is the pre-discount one, so the net unit price is
 *   derived from the net line total instead. Division by a zero or negative
 *   quantity is not attempted; such a line keeps its total as its unit price.
 * - `totalPriceCents` is already net, and is passed through untouched.
 */
export function toNetLine(line: PricedLine): NetLine {
	const quantity = line.quantity ?? 1;
	// `?? 0` guards a review row created before this shape existed: a
	// `pending_receipts` row written by the previous deploy has no discount on
	// it, and `undefined !== 0` would otherwise send every such line down the
	// derive branch.
	const discountCents = line.discountCents ?? 0;
	const unitPriceCents = printedUnitPriceCents(line);

	if (discountCents === 0 && unitPriceCents !== null) {
		return {
			quantity,
			unitPriceCents,
			totalPriceCents: line.totalPriceCents,
		};
	}

	return {
		quantity,
		unitPriceCents:
			quantity > 0
				? Math.round(line.totalPriceCents / quantity)
				: line.totalPriceCents,
		totalPriceCents: line.totalPriceCents,
	};
}
