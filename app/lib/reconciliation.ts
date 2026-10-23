/**
 * Receipts validate themselves: four independent arithmetic checks ("oracles")
 * over a receipt's own printed numbers, with no external ground truth needed.
 * Shared by the bench (scoring extracted/gold receipts) and, later, an
 * exception-based review flow in the app. See bench/README.md for the traps
 * each oracle exists to catch.
 *
 * Money is integer cents throughout, per this repo's convention.
 */

/**
 * The units a line can be sold in. A value rather than a bare type because
 * `app/lib/extraction-schema.ts` has to enumerate them for the extraction
 * contract, and `weighedLineTolerance` below keys off the measured ones — one
 * list, no "keep in sync" comment. `l` is a volume printed as the amount
 * sold (fuel, a drink from a tap), never a pack size in the product's name.
 */
export const UNITS = ["pieces", "kg", "l"] as const;

export type ReconciliationUnit = (typeof UNITS)[number];

/**
 * Sold by a measured amount — a weight or a volume — rather than counted.
 * Such a line is priced from an unrounded amount, and its printed amount is
 * what a per-unit price divides by.
 */
export function isMeasuredUnit(unit: ReconciliationUnit): boolean {
	return unit !== "pieces";
}

export type ReconciliationLine = {
	/** Only used to identify a line in failure messages. */
	rawName?: string;
	unit?: ReconciliationUnit;
	grossPriceCents: number;
	discountCents: number;
	totalPriceCents: number;
	/** Store-specific VAT class code, e.g. "A", "B", "I1". */
	taxClass?: string;
	ean?: string;
};

export type ReconciliationReceipt = {
	totalPaidCents: number;
	/** An unattributable basket-level discount (e.g. a "Freebie" line) with no item to hang it on. */
	basketDiscountCents?: number;
	/**
	 * A printed loyalty/savings total that MUST reconcile against the sum of
	 * line discounts (Lidl "Total Poupança", Pingo Doce "TOTAL POUPANÇA").
	 */
	totalSavingsCents?: number;
	/**
	 * A printed savings figure that documents a promotion already baked into
	 * each line's price and must NOT be checked against line discounts
	 * (Continente's shelf-tag "Poupança"). Intentionally unused by any oracle
	 * below — recording it here (rather than as `totalSavingsCents`) is what
	 * keeps it out of the arithmetic.
	 */
	reportedSavingsCents?: number;
	items: ReconciliationLine[];
};

export type ReconciliationOracle = "total" | "vat-class" | "savings" | "ean";

export type ReconciliationFailure = {
	oracle: ReconciliationOracle;
	message: string;
};

export type ReconciliationResult = {
	ok: boolean;
	failures: ReconciliationFailure[];
};

function sumCents(
	items: ReconciliationLine[],
	pick: (item: ReconciliationLine) => number,
): number {
	return items.reduce((sum, item) => sum + pick(item), 0);
}

function describeLine(item: ReconciliationLine): string {
	return item.rawName ? `"${item.rawName}"` : "item";
}

/**
 * A weighed line (sold by kg) is priced from an unrounded quantity × unit
 * price and only rounded to the cent once, at the end. Summing the
 * already-rounded per-line totals can therefore land up to half a cent off
 * the printed total per weighed line — not an error. See the Celeiro case in
 * bench/README.md. A line sold by the litre is priced the same way, so it
 * gets the same half cent.
 */
export function weighedLineTolerance(items: ReconciliationLine[]): number {
	const weighedCount = items.filter(
		(item) => item.unit !== undefined && isMeasuredUnit(item.unit),
	).length;
	return Math.ceil(weighedCount * 0.5);
}

/**
 * Oracle 1 (global): line totals, net of any basket-level discount, must sum
 * to what was paid — within the rounding tolerance weighed lines allow for.
 */
function checkTotal(receipt: ReconciliationReceipt): ReconciliationFailure[] {
	const linesTotal = sumCents(receipt.items, (item) => item.totalPriceCents);
	const expected = linesTotal - (receipt.basketDiscountCents ?? 0);
	const diff = Math.abs(expected - receipt.totalPaidCents);
	const tolerance = weighedLineTolerance(receipt.items);
	if (diff <= tolerance) return [];
	return [
		{
			oracle: "total",
			message: `Lines sum to ${expected} cents (net of basket discount) but totalPaidCents is ${receipt.totalPaidCents} cents — diff ${diff}, tolerance ${tolerance}.`,
		},
	];
}

/**
 * Oracle 2 (per VAT class): every line's gross price minus its discount must
 * equal its net total. Checking this per line, tagged by tax class, catches
 * a line whose discount/gross breakdown is wrong even when the receipt-wide
 * total still happens to balance (oracle 1 only sees the net figures, so a
 * miscount that keeps the net total correct passes it silently) — and
 * localises the failure to the class it's in rather than the whole receipt.
 */
function checkVatClassInvariant(
	receipt: ReconciliationReceipt,
): ReconciliationFailure[] {
	const failures: ReconciliationFailure[] = [];
	for (const item of receipt.items) {
		if (item.taxClass === undefined) continue;
		const expectedTotal = item.grossPriceCents - item.discountCents;
		if (expectedTotal === item.totalPriceCents) continue;
		failures.push({
			oracle: "vat-class",
			message: `Tax class ${item.taxClass}: ${describeLine(item)} has grossPriceCents ${item.grossPriceCents} - discountCents ${item.discountCents} = ${expectedTotal}, but totalPriceCents is ${item.totalPriceCents}.`,
		});
	}
	return failures;
}

/**
 * Oracle 3 (savings): where a receipt prints a binding savings total
 * (`totalSavingsCents`), the line discounts must sum to it. A merely
 * *reported* savings figure (`reportedSavingsCents`) is deliberately a
 * different field and is never checked here — see the Continente case in
 * bench/README.md, where the "poupança" documents a promotion already priced
 * into each line and checking it would flag a correct receipt as wrong.
 */
function checkSavings(receipt: ReconciliationReceipt): ReconciliationFailure[] {
	if (receipt.totalSavingsCents === undefined) return [];
	const discountSum = sumCents(receipt.items, (item) => item.discountCents);
	if (discountSum === receipt.totalSavingsCents) return [];
	return [
		{
			oracle: "savings",
			message: `Line discounts sum to ${discountSum} cents but totalSavingsCents is ${receipt.totalSavingsCents} cents.`,
		},
	];
}

/** GTIN lengths this oracle knows how to checksum; anything else (e.g. a store's internal weighed-item PLU) is skipped, not flagged. */
const CHECKSUMMABLE_EAN_LENGTHS = new Set([8, 12, 13, 14]);

/**
 * Validates a GTIN-family barcode (EAN-8/UPC-12/EAN-13/GTIN-14) check digit:
 * weights alternate 3, 1, 3, 1, ... starting from the digit adjacent to the
 * check digit and moving left, which is what makes the same formula work
 * across all four lengths.
 */
export function isValidGtinChecksum(code: string): boolean {
	if (!/^\d+$/.test(code) || !CHECKSUMMABLE_EAN_LENGTHS.has(code.length)) {
		return false;
	}
	const digits = code.split("").map(Number);
	const checkDigit = digits[digits.length - 1] as number;
	const dataDigits = digits.slice(0, -1);
	const sum = dataDigits.reduce((acc, digit, i) => {
		const positionFromRight = dataDigits.length - 1 - i;
		const weight = positionFromRight % 2 === 0 ? 3 : 1;
		return acc + digit * weight;
	}, 0);
	const expected = (10 - (sum % 10)) % 10;
	return expected === checkDigit;
}

/**
 * Oracle 4 (EAN checksum): where a line carries a barcode of a plausible
 * GTIN length, its check digit must validate. Barcodes of other lengths
 * (e.g. a 7-digit in-store weighed-item PLU) are not GTINs and are skipped
 * rather than flagged — see the Celeiro case in bench/README.md.
 */
function checkEans(receipt: ReconciliationReceipt): ReconciliationFailure[] {
	const failures: ReconciliationFailure[] = [];
	for (const item of receipt.items) {
		if (!item.ean) continue;
		if (
			!/^\d+$/.test(item.ean) ||
			!CHECKSUMMABLE_EAN_LENGTHS.has(item.ean.length)
		) {
			continue;
		}
		if (isValidGtinChecksum(item.ean)) continue;
		failures.push({
			oracle: "ean",
			message: `${describeLine(item)} has EAN ${item.ean} with an invalid check digit.`,
		});
	}
	return failures;
}

/** Runs all four reconciliation oracles and merges their failures. */
export function reconcileReceipt(
	receipt: ReconciliationReceipt,
): ReconciliationResult {
	const failures = [
		...checkTotal(receipt),
		...checkVatClassInvariant(receipt),
		...checkSavings(receipt),
		...checkEans(receipt),
	];
	return { ok: failures.length === 0, failures };
}
