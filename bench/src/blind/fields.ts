/**
 * Which fields the blind check is actually about.
 *
 * The gold set was transcribed by Claude and then verified by hand, so it is
 * not independent evidence for a Claude adapter. But that only matters where
 * nothing else can catch a wrong label. `bench/README.md`'s reconciliation
 * oracles already validate the money independently — line arithmetic, the
 * sum against the printed total, the per-class VAT block, the EAN checksum —
 * so a wrong price survives neither the oracles nor the human pass. A wrong
 * *name* survives both: no arithmetic contradicts "MAÇÃ ROYAL" when the
 * receipt printed "MACA ROYAL GALA", and a human reading a plausible
 * pre-filled string is anchored by it (see the README's anti-anchoring
 * section).
 *
 * So these are the fields where gold could be quietly wrong in Claude's
 * direction, and they are the only ones this check scores.
 */

import type { LineField, ReceiptField, ScoredField } from "../score/fields";

/**
 * `quantity` and `unitPriceCents` are excluded despite being partly
 * oracle-free: when both are present, `quantity x unitPrice = gross` is an
 * arithmetic check, and when they are absent there is nothing to disagree
 * about. `taxClass` / `taxRatePercent` are excluded because oracle 3 tests
 * them against the receipt's own printed VAT block.
 */
export const ORACLE_FREE_LINE_FIELDS: readonly LineField[] = [
	"rawName",
	"unit",
	"storeSection",
	"storeProductCode",
];

/**
 * `totalPaidCents`, `totalSavingsCents` and `basketDiscountCents` are
 * excluded — all three are reconciled against the line sum. `currency` is
 * excluded as effectively constant across a one-country corpus: it would
 * pad the denominator with 12 free agreements and flatter every pass.
 * `transactionDay` is excluded because it is `transactionDate` at coarser
 * precision: including both would count one disagreement twice, and on a
 * receipt where only the clock time differs it would count an agreement the
 * finer field already scored as a miss.
 */
export const ORACLE_FREE_RECEIPT_FIELDS: readonly ReceiptField[] = [
	"storeName",
	"storeAddress",
	"transactionDate",
];

/**
 * The one field the gate is really about. `rawName` is what the app's
 * entity resolution keys on, it is the field with the most comparisons per
 * receipt, and it is the one with no oracle at all — the headline number is
 * reported for it alone as well as for the whole set, because burying it in
 * an average with `unit` (near-constant) would dilute exactly the signal
 * being measured.
 */
export const HEADLINE_BLIND_FIELD: LineField = "rawName";

export const ORACLE_FREE_FIELDS: readonly ScoredField[] = [
	...ORACLE_FREE_LINE_FIELDS,
	...ORACLE_FREE_RECEIPT_FIELDS,
];
