/**
 * The canonical extraction contract: one Zod schema describing everything a
 * receipt extraction may say. The app parses model output against it and the
 * bench validates every gold file's `truth` block and every adapter's mapped
 * output against the same schema (`bench/src/schema.ts` re-exports this
 * module) — see bench/README.md for the field-by-field rationale (tax
 * markers, discount shapes, weight-omitted lines, etc).
 *
 * It lives in `app/lib/` rather than in the bench because the app is what
 * ships: the bench measured this contract, so the app must run the same one.
 * The same direction `bench/src/prep.ts` and `bench/src/reconcile.ts` already
 * point in.
 *
 * Money is integer cents, never floats — the repo-wide rule. `null` means
 * "the receipt does not print this", never a fabricated value.
 */

import { z } from "zod";
import { type ReconciliationReceipt, UNITS } from "./reconciliation";

export { UNITS };

const centsSchema = z.number().int();

export const canonicalLineSchema = z
	.object({
		rawName: z.string().min(1),
		quantity: z.number().nullable(),
		unit: z.enum(UNITS),
		unitPriceCents: centsSchema.nullable(),
		grossPriceCents: centsSchema,
		discountCents: centsSchema,
		totalPriceCents: centsSchema,
		taxClass: z.string().min(1),
		taxRatePercent: z.number(),
		storeSection: z.string().min(1).optional(),
		storeProductCode: z.string().min(1).optional(),
		ean: z.string().min(1).optional(),
		/**
		 * A checksummable barcode whose GTIN-ness is unconfirmed (as opposed to
		 * `ean`, recorded when it is). Deliberately not read by the
		 * reconciliation bridge — the oracle's EAN check is scoped to `ean`
		 * only; widening it to include unverified barcodes is a separate call.
		 */
		barcode: z.string().min(1).optional(),
		originalUnitPriceCents: centsSchema.optional(),
		loyaltyDiscountCents: centsSchema.optional(),
		discountPercent: z.number().optional(),
		lineKind: z.string().min(1).optional(),
		/**
		 * A bottle/can deposit charge (positive) or a deposit refund voucher
		 * (negative), such as `VALE REEMBOLSO DEPOSITOS -0,10`. Present only
		 * when true, the way `lineKind` is only written for a line that isn't a
		 * plain product. A gold deposit line is also marked
		 * `lineKind: "deposit"`, which is what the bench would score — no gold
		 * receipt has one yet. The app takes these lines out of the items at
		 * ingest and keeps their sum on the receipt (`receipt-deposits.ts`).
		 */
		isDeposit: z.literal(true).optional(),
		/** Set when a rendered page and its own PDF text layer disagree — bench/README.md's `lidl-A` case. */
		rawNameFromTextLayer: z.string().min(1).optional(),
		/** Field names on this line that are a judgement call or genuinely hard to read. */
		lowConfidence: z.array(z.string().min(1)).optional(),
	})
	.strict();

export const canonicalReceiptSchema = z
	.object({
		store: z
			.object({
				name: z.string().min(1),
				address: z.string().min(1),
			})
			.strict(),
		transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/),
		currency: z.string().regex(/^[A-Z]{3}$/),
		receiptKind: z.string().min(1),
		pantryRelevant: z.boolean(),
		totalPaidCents: centsSchema,
		totalSavingsCents: centsSchema.optional(),
		loyaltySavingsCents: centsSchema.optional(),
		/** Reported but NOT deducted (Continente shelf-tag promotions) — deliberately unused by reconcileReceipt. */
		reportedSavingsCents: centsSchema.optional(),
		basketDiscountCents: centsSchema.optional(),
		/**
		 * Loyalty-card balance printed as coming off before the total to pay.
		 * `totalPaidCents` is the amount before it, and no oracle reads it. The
		 * app then takes it off as a discount, since it isn't the user's own
		 * money (`receipt-settlement.ts`).
		 */
		cardBalanceUsedCents: centsSchema.optional(),
		/**
		 * The printed total to pay, after card balance and before any payment.
		 * It proves whether the balance came off, or was the way of paying.
		 */
		amountDueCents: centsSchema.optional(),
		lineRoundingDeltaCents: centsSchema.optional(),
		items: z.array(canonicalLineSchema).min(1),
	})
	.strict();

export type CanonicalLine = z.infer<typeof canonicalLineSchema>;
export type CanonicalReceipt = z.infer<typeof canonicalReceiptSchema>;

/**
 * Bridges an extraction into the shape `reconcileReceipt` reads, so the four
 * oracles can be run over anything this contract describes — a model's answer
 * in the app, a gold file in the bench. It lives here rather than in
 * `reconciliation.ts` because that module knows nothing about this schema, and
 * the dependency only points one way.
 */
export function toReconciliationReceipt(
	receipt: CanonicalReceipt,
): ReconciliationReceipt {
	return {
		totalPaidCents: receipt.totalPaidCents,
		basketDiscountCents: receipt.basketDiscountCents,
		totalSavingsCents: receipt.totalSavingsCents,
		reportedSavingsCents: receipt.reportedSavingsCents,
		items: receipt.items.map((item) => ({
			rawName: item.rawName,
			unit: item.unit,
			grossPriceCents: item.grossPriceCents,
			discountCents: item.discountCents,
			totalPriceCents: item.totalPriceCents,
			taxClass: item.taxClass,
			ean: item.ean,
		})),
	};
}
