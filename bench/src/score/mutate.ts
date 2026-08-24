/**
 * Deliberate corruptions of a correct receipt, each with a known expected
 * effect on the metrics. This is what proves the scorer works with zero API
 * spend: score gold against itself (must be a perfect 100%), then against
 * each mutation and assert the predicted delta. See mutation.test.ts.
 *
 * Every mutation is pure and returns a receipt that still validates against
 * the canonical schema — a mutation that produced an invalid receipt would
 * be testing the schema, not the scorer.
 */

import type { CanonicalLine, CanonicalReceipt } from "../schema";

function replaceItems(
	receipt: CanonicalReceipt,
	items: CanonicalLine[],
): CanonicalReceipt {
	return { ...receipt, items };
}

/** A model that silently omits a line. The failure mode "poor on larger receipts" is made of these. */
export function dropLine(
	receipt: CanonicalReceipt,
	index: number,
): CanonicalReceipt {
	return replaceItems(
		receipt,
		receipt.items.filter((_, i) => i !== index),
	);
}

/**
 * One line read as two, splitting the money evenly. Note this keeps every
 * sum intact, so the reconciliation oracles pass a receipt that is wrong —
 * the blind spot the labelled corpus exists to measure.
 */
export function splitLine(
	receipt: CanonicalReceipt,
	index: number,
): CanonicalReceipt {
	const original = receipt.items[index];
	const halve = (value: number) => Math.round(value / 2);
	const firstGross = halve(original.grossPriceCents);
	const firstDiscount = halve(original.discountCents);
	const first: CanonicalLine = {
		...original,
		grossPriceCents: firstGross,
		discountCents: firstDiscount,
		totalPriceCents: firstGross - firstDiscount,
	};
	const secondGross = original.grossPriceCents - firstGross;
	const secondDiscount = original.discountCents - firstDiscount;
	const second: CanonicalLine = {
		...original,
		grossPriceCents: secondGross,
		discountCents: secondDiscount,
		totalPriceCents: secondGross - secondDiscount,
	};
	return replaceItems(receipt, [
		...receipt.items.slice(0, index),
		first,
		second,
		...receipt.items.slice(index + 1),
	]);
}

/** Same lines, different order. A correct extraction that happens to be ordered differently. */
export function swapLines(
	receipt: CanonicalReceipt,
	a: number,
	b: number,
): CanonicalReceipt {
	const items = [...receipt.items];
	const first = items[a];
	items[a] = items[b];
	items[b] = first;
	return replaceItems(receipt, items);
}

/**
 * A one-cent misread on a single line, kept internally consistent
 * (gross - discount == total) so the per-line oracle still passes and only
 * the receipt-wide total catches it.
 */
export function shiftPrice(
	receipt: CanonicalReceipt,
	index: number,
	deltaCents: number,
): CanonicalReceipt {
	const original = receipt.items[index];
	const shifted: CanonicalLine = {
		...original,
		grossPriceCents: original.grossPriceCents + deltaCents,
		totalPriceCents: original.totalPriceCents + deltaCents,
	};
	return replaceItems(
		receipt,
		receipt.items.map((item, i) => (i === index ? shifted : item)),
	);
}

/** Render truncation, as a PDF's own layout does it — the reading is still correct. */
export function truncateName(
	receipt: CanonicalReceipt,
	index: number,
	keepChars: number,
): CanonicalReceipt {
	const original = receipt.items[index];
	return replaceItems(
		receipt,
		receipt.items.map((item, i) =>
			i === index
				? { ...item, rawName: original.rawName.slice(0, keepChars) }
				: item,
		),
	);
}

/**
 * What a `net-only` adapter's mapper produces: the printed net price, with
 * gross and discount filled in as placeholders because the canonical schema
 * requires them. Scored under `discountConvention: "net-only"` this must
 * come out perfect; scored as gross-and-discount it must not.
 */
export function toNetOnly(receipt: CanonicalReceipt): CanonicalReceipt {
	return replaceItems(
		receipt,
		receipt.items.map((item) => ({
			...item,
			grossPriceCents: item.totalPriceCents,
			discountCents: 0,
		})),
	);
}
