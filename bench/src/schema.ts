/**
 * The canonical extraction contract: one Zod schema mirroring the gold
 * `truth` shape. Every adapter's output is mapped into `canonicalReceiptSchema`
 * and every gold file's `truth` block validates against it — see
 * bench/README.md for the field-by-field rationale (tax markers, discount
 * shapes, weight-omitted lines, etc).
 *
 * Money is integer cents, never floats — same rule as the app. `null` means
 * "the receipt does not print this", never a fabricated value.
 */

import { z } from "zod";

/** Must stay in sync with ReconciliationUnit in app/lib/reconciliation.ts. */
export const UNITS = ["pieces", "kg"] as const;

/**
 * How the source file was captured. Closed on purpose: prep.ts switches on
 * this exhaustively, so a fifth value should fail loudly here rather than
 * silently falling through prep.
 */
export const CAPTURE_KINDS = [
	"photo",
	"app-share",
	"app-export",
	"email-pdf",
] as const;

/**
 * A receipt's `strata` array must contain exactly one of these — see
 * `LENGTH_STRATA` usage in split.ts, which stratifies dev/test by this axis.
 */
export const LENGTH_STRATA = [
	"single-item",
	"short",
	"medium",
	"long",
] as const;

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
		lineRoundingDeltaCents: centsSchema.optional(),
		items: z.array(canonicalLineSchema).min(1),
	})
	.strict();

export const goldSourceSchema = z
	.object({
		file: z.string().min(1),
		capture: z.enum(CAPTURE_KINDS),
		hasTextLayer: z.boolean(),
		transcribedBy: z.string().min(1),
	})
	.strict();

export const goldFileSchema = z
	.object({
		id: z.string().regex(/^\d{4}-\d{2}-\d{2}_[a-z0-9-]+_\d{3}$/),
		source: goldSourceSchema,
		strata: z.array(z.string().min(1)).min(1),
		truth: canonicalReceiptSchema,
		notes: z.string().min(1),
	})
	.strict()
	.superRefine((gold, ctx) => {
		const lengthStrata = gold.strata.filter((s) =>
			(LENGTH_STRATA as readonly string[]).includes(s),
		);
		if (lengthStrata.length !== 1) {
			ctx.addIssue({
				code: "custom",
				path: ["strata"],
				message: `strata must contain exactly one of ${LENGTH_STRATA.join(", ")}, found: ${lengthStrata.join(", ") || "none"}`,
			});
		}
	});

export type CanonicalLine = z.infer<typeof canonicalLineSchema>;
export type CanonicalReceipt = z.infer<typeof canonicalReceiptSchema>;
export type GoldSource = z.infer<typeof goldSourceSchema>;
export type GoldFile = z.infer<typeof goldFileSchema>;
