/**
 * What the two fixed-schema doc parsers (`azure-doc-intelligence`,
 * `aws-textract`) have in common, which is mostly the awkward part: their
 * output schema is narrower than the canonical contract, so every mapper has
 * to put *something* in a required canonical field the service has no slot
 * for.
 *
 * The rule this file encodes, and the one to keep applying when a third
 * parser arrives:
 *
 * - A field the service's schema **cannot express at all** goes in the
 *   adapter's `notAttemptedFields`. Scoring then records `not-attempted` and
 *   leaves it out of the accuracy denominator entirely — the canonical value
 *   here is filler nobody scores, and it is a sentinel precisely so that a
 *   wiring mistake shows up as an obviously-wrong value rather than as a
 *   plausible one that quietly counts as correct.
 * - A field the service **has a slot for but did not return** is a real miss:
 *   the sentinel stands, the field is scored, and it counts as wrong. That is
 *   what a consumer of the tool would actually experience.
 *
 * Every sentinel below is chosen so it can never coincidentally equal a gold
 * value. No sentinel is ever derived from this corpus's own habits — a
 * missing currency must not default to `EUR` just because all 39 receipts are
 * in euros, which would be fitting the mapper to the test set (the plan's
 * anti-leak rule applies to mappers exactly as it does to prompts).
 */

import type { ScoredField } from "../score/fields";

/** Stands in for any required canonical string the service did not give us. */
export const UNKNOWN_TEXT = "n/a";

/** ISO 4217's own code for "no currency involved" — a real code that no receipt is priced in. */
export const UNKNOWN_CURRENCY = "XXX";

/** Shaped like a canonical timestamp (the schema demands that) and equal to no receipt's date. */
export const UNKNOWN_TIMESTAMP = "0001-01-01T00:00:00";

/** `receiptKind` and `pantryRelevant` are Bench B classification — required by the schema, scored by nothing. */
export const UNKNOWN_RECEIPT_KIND = "unknown";

/**
 * Fields no receipt-oriented doc parser in this bench expresses: per-line VAT
 * (both services report tax only as a receipt-level total, if at all), the
 * shelf section, and a GTIN as such. `storeProductCode` *is* expressed by
 * both — as a printed product code, which is what that field means — so it is
 * deliberately absent from this list.
 */
export const DOC_PARSER_NOT_ATTEMPTED: readonly ScoredField[] = [
	"taxClass",
	"taxRatePercent",
	"storeSection",
	"ean",
	"lineKind",
	// Azure has no receipt-level discount field at all. Textract has a
	// `DISCOUNT` summary type, but the API does not define whether it is a
	// basket-level deduction (canonical `basketDiscountCents`, subtracted from
	// the line sum by oracle 1) or a merely-reported savings figure (canonical
	// `totalSavingsCents`, which oracle 3 then requires the line discounts to
	// sum to). Those two readings have opposite oracle consequences, and
	// guessing between them would put a mapper's coin-flip into the score, so
	// neither is claimed. The raw response is kept, so a later PR that
	// establishes the semantics can revisit this without re-billing.
	"totalSavingsCents",
	"basketDiscountCents",
];

/**
 * Amounts arrive as floats (Azure's `valueCurrency.amount`) and the rest of
 * this repo is integer cents end to end.
 *
 * The conversion goes through the number's decimal *string* rather than
 * `Math.round(amount * 100)`, because the multiplication is the step that
 * loses the value: `1.005 * 100` is `100.49999999999999` in binary floating
 * point, which rounds to 100 cents and silently drops a cent. Splitting the
 * printed decimal instead rounds half away from zero on the digits the
 * service actually sent.
 */
export function amountToCents(amount: number): number {
	const sign = amount < 0 ? -1 : 1;
	const text = Math.abs(amount).toString();
	// Exponent notation is not a money amount; fall back rather than mis-split it.
	if (text.includes("e")) return sign * Math.round(Math.abs(amount) * 100);

	const [whole, fraction = ""] = text.split(".");
	const cents =
		Number.parseInt(whole, 10) * 100 +
		Number.parseInt(fraction.slice(0, 2).padEnd(2, "0") || "0", 10);
	const roundUp = Number.parseInt(fraction.charAt(2) || "0", 10) >= 5;
	return sign * (cents + (roundUp ? 1 : 0));
}
