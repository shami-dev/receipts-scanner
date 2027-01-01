/**
 * The JSON-schema-facing mirror of `canonicalReceiptSchema`, and the mapper
 * back to it.
 *
 * OpenAI's strict structured-output mode requires every property to be
 * `required` — an absent field is signalled by `null`, not by omitting the
 * key — so a plain `.optional()` field (which only accepts a missing key or
 * `undefined`) cannot itself be the wire schema. Every field the canonical
 * schema marks optional is `.nullable()` here instead, and `mapOpenAiReceipt`
 * turns `null` back into `undefined` before handing the result to
 * `canonicalReceiptSchema.parse`, which stays the single source of truth for
 * what a valid extraction looks like.
 *
 * Deliberately excluded from the model's target, even though
 * `canonicalReceiptSchema` allows them: `barcode`, `rawNameFromTextLayer` and
 * `lowConfidence` are gold-transcription annotations (unconfirmed-GTIN
 * judgement, an alternate accepted reading, a human transcriber's doubt
 * list) — an extraction model has no business producing them, and the bench's
 * scorer already excludes them from comparison (see bench/src/score/fields.ts).
 *
 * Shared with the bench, which re-exports it from
 * `bench/src/adapters/openai-schema.ts`: the app must send the models the same
 * target shape the bench measured, and Anthropic's and Gemini's adapters reuse
 * this wire schema too.
 */

import { z } from "zod";
import {
	type CanonicalLine,
	type CanonicalReceipt,
	canonicalLineSchema,
	canonicalReceiptSchema,
	UNITS,
} from "./extraction-schema";

const centsSchema = z.number().int();

export const openaiLineSchema = z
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
		storeSection: z.string().min(1).nullable(),
		storeProductCode: z.string().min(1).nullable(),
		ean: z.string().min(1).nullable(),
		originalUnitPriceCents: centsSchema.nullable(),
		loyaltyDiscountCents: centsSchema.nullable(),
		discountPercent: z.number().nullable(),
		lineKind: z.string().min(1).nullable(),
		/**
		 * A plain boolean on the wire: strict structured output needs every key,
		 * and a deposit is a yes-or-no the model can always answer. Only a `true`
		 * survives the mapping — see `isDeposit` on `canonicalLineSchema`.
		 */
		isDeposit: z.boolean(),
	})
	.strict();

export const openaiReceiptSchema = z
	.object({
		store: z
			.object({ name: z.string().min(1), address: z.string().min(1) })
			.strict(),
		transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/),
		currency: z.string().regex(/^[A-Z]{3}$/),
		receiptKind: z.string().min(1),
		pantryRelevant: z.boolean(),
		totalPaidCents: centsSchema,
		totalSavingsCents: centsSchema.nullable(),
		loyaltySavingsCents: centsSchema.nullable(),
		reportedSavingsCents: centsSchema.nullable(),
		basketDiscountCents: centsSchema.nullable(),
		cardBalanceUsedCents: centsSchema.nullable(),
		amountDueCents: centsSchema.nullable(),
		items: z.array(openaiLineSchema).min(1),
	})
	.strict();

export type OpenAiLine = z.infer<typeof openaiLineSchema>;
export type OpenAiReceipt = z.infer<typeof openaiReceiptSchema>;

function undef<T>(value: T | null): T | undefined {
	return value === null ? undefined : value;
}

function mapOpenAiLine(line: OpenAiLine): CanonicalLine {
	return canonicalLineSchema.parse({
		rawName: line.rawName,
		quantity: line.quantity,
		unit: line.unit,
		unitPriceCents: line.unitPriceCents,
		grossPriceCents: line.grossPriceCents,
		discountCents: line.discountCents,
		totalPriceCents: line.totalPriceCents,
		taxClass: line.taxClass,
		taxRatePercent: line.taxRatePercent,
		storeSection: undef(line.storeSection),
		storeProductCode: undef(line.storeProductCode),
		ean: undef(line.ean),
		originalUnitPriceCents: undef(line.originalUnitPriceCents),
		loyaltyDiscountCents: undef(line.loyaltyDiscountCents),
		discountPercent: undef(line.discountPercent),
		lineKind: undef(line.lineKind),
		isDeposit: line.isDeposit ? true : undefined,
	});
}

/** Parses the model's raw JSON against the wire schema, maps nulls to undefined, and re-validates against the canonical schema. Throws a ZodError on either failure — callers turn that into an AdapterResult "schema" failure. */
export function mapOpenAiReceipt(rawJson: unknown): CanonicalReceipt {
	const raw = openaiReceiptSchema.parse(rawJson);
	return canonicalReceiptSchema.parse({
		store: raw.store,
		transactionDate: raw.transactionDate,
		currency: raw.currency,
		receiptKind: raw.receiptKind,
		pantryRelevant: raw.pantryRelevant,
		totalPaidCents: raw.totalPaidCents,
		totalSavingsCents: undef(raw.totalSavingsCents),
		loyaltySavingsCents: undef(raw.loyaltySavingsCents),
		reportedSavingsCents: undef(raw.reportedSavingsCents),
		basketDiscountCents: undef(raw.basketDiscountCents),
		cardBalanceUsedCents: undef(raw.cardBalanceUsedCents),
		amountDueCents: undef(raw.amountDueCents),
		items: raw.items.map(mapOpenAiLine),
	});
}
