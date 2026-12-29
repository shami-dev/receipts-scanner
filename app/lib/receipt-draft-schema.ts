import { z } from "zod";
import { canonicalLineSchema, UNITS } from "~/lib/extraction-schema";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { CURRENCY_CODE } from "~/lib/receipt-limits";
import { CATEGORY_IDS } from "~/lib/receipt-taxonomy";

const centsSchema = z.number().int();

/**
 * One item as the review form holds it. Looser than the extraction's own line
 * schema on purpose: a parked review is unfinished by definition, so a
 * hand-added row may still have no name, and a subcategory or product may
 * still be blank. Save checks all of that (`validateDraft`,
 * `isWritableReceiptEdit`) when it is finally pressed.
 */
const draftItemSchema = canonicalLineSchema
	.extend({
		rawName: z.string(),
		taxClass: z.string(),
		category: z.enum(CATEGORY_IDS),
		subcategory: z.string(),
		productType: z.string(),
		pantryRelevant: z.boolean(),
		// Absent on a draft parked before sizes, which then follow the name.
		packSize: z.string().optional(),
		knownPackSize: z
			.object({
				size: z.string(),
				lastTime: z
					.object({
						productKey: z.string(),
						chainKey: z.string(),
						otherStore: z.literal(true).optional(),
					})
					.optional(),
			})
			.optional(),
		scanPick: z
			.object({
				productId: z.string().nullable(),
				choices: z.array(z.string()).optional(),
				suggested: z
					.object({ name: z.string(), subcategoryId: z.string().optional() })
					.optional(),
				answered: z.literal(true).optional(),
			})
			.optional(),
	})
	// Drop, don't refuse, a field this list doesn't know: a row scanned before
	// one was retired still carries it, and Save never reads it.
	.strip();

/** A parked review's whole form state — `ReceiptDraft`, checked field by field. */
const receiptDraftSchema = z
	.object({
		store: z.object({
			name: z.string(),
			address: z.string().nullable(),
		}),
		transactionDate: z.string(),
		currency: z.string().regex(CURRENCY_CODE),
		totalPaidCents: centsSchema,
		totalPaidInput: z.string(),
		basketDiscountCents: centsSchema.optional(),
		basketDiscountInput: z.string().optional(),
		depositCents: centsSchema,
		depositInput: z.string(),
		items: z
			.array(
				z.object({
					id: z.number().int().nonnegative(),
					item: draftItemSchema,
					quantityInput: z.string(),
					unitInput: z.string(),
					totalInput: z.string(),
					// An object with a flag nothing reads any more, on a draft
					// parked before an item's product and category were one field.
					manual: z
						.union([z.literal(true), z.object({})])
						.transform(() => true as const)
						.optional(),
					changeElsewhere: z.boolean().optional(),
					soldBefore: z
						.object({
							unit: z.enum(UNITS),
							unitPriceCents: centsSchema.nullable(),
							grossPriceCents: centsSchema,
						})
						.optional(),
				}),
			)
			.max(500),
		nextItemId: z.number().int().nonnegative(),
		excludedCents: centsSchema,
	})
	// Row ids are React keys and `nextItemId` hands out the next one: a repeat,
	// or one not below it, would collide with the next "Add item".
	.refine(
		(draft) =>
			new Set(draft.items.map((entry) => entry.id)).size ===
				draft.items.length &&
			draft.items.every((entry) => entry.id < draft.nextItemId),
	) satisfies z.ZodType<ReceiptDraft>;

/** Far above any real receipt's draft; a cap so the column can't be used as storage. */
const MAX_DRAFT_JSON_LENGTH = 256 * 1024;

/**
 * A parked review's draft, or `null` when it isn't one. Used on the way in —
 * the Review later payload is the browser's, so nothing in it is trusted — and
 * on the way out, so a stored draft that no longer fits today's shape reopens
 * as a fresh review instead of breaking the page.
 */
export function parseReceiptDraft(value: unknown): ReceiptDraft | null {
	const result = receiptDraftSchema.safeParse(value);
	return result.success ? result.data : null;
}

/** {@link parseReceiptDraft} for the JSON text a form field carries. */
export function parseReceiptDraftJson(json: string): ReceiptDraft | null {
	if (json.length > MAX_DRAFT_JSON_LENGTH) return null;
	try {
		return parseReceiptDraft(JSON.parse(json));
	} catch {
		return null;
	}
}
