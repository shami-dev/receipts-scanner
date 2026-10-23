/**
 * Azure Document Intelligence `prebuilt-receipt` → `CanonicalReceipt`.
 *
 * This mapper is the variable for this adapter the way the prompt is for a
 * vision model: the service takes no instructions at all, so every choice
 * about what its fixed schema *means* is made here and is the thing a future
 * PR would iterate on. Read `doc-parser.ts` first — it carries the rule for
 * unexpressible fields and the sentinels used below.
 *
 * `prebuilt-receipt` returns, per line item: `Description`, `Quantity`,
 * `QuantityUnit`, `Price` (unit price), `ProductCode` and `TotalPrice`. It
 * reports tax only as a receipt-level `TotalTax`, never per line, which is
 * why `taxClass`/`taxRatePercent` are not-attempted rather than guessed.
 * Prices come back as `valueCurrency`, whose `currencyCode` is the only
 * currency signal the service gives — there is no receipt-level currency
 * field, so the first priced value that resolves one wins.
 */

import type {
	AnalyzeResultOutput,
	DocumentFieldOutput,
} from "@azure-rest/ai-document-intelligence";
import { type CanonicalReceipt, canonicalReceiptSchema } from "../schema";
import {
	amountToCents,
	UNKNOWN_CURRENCY,
	UNKNOWN_RECEIPT_KIND,
	UNKNOWN_TEXT,
	UNKNOWN_TIMESTAMP,
} from "./doc-parser";

export const AZURE_MAP_VERSION = "v1";

/** The docType `prebuilt-receipt` emits; anything else is a different model's output and not this mapper's job. */
const RECEIPT_DOC_TYPES = /^receipt/i;

function field(
	fields: Record<string, DocumentFieldOutput> | undefined,
	name: string,
): DocumentFieldOutput | undefined {
	return fields?.[name];
}

/**
 * `content` is what the service actually read off the page, which is what
 * gold records; the typed value is a normalized reading of it. Preferring the
 * typed value keeps numbers numeric, but for text the printed form is the
 * target.
 */
function text(f: DocumentFieldOutput | undefined): string | undefined {
	const value = f?.valueString ?? f?.content;
	return value?.trim() || undefined;
}

function cents(f: DocumentFieldOutput | undefined): number | undefined {
	const amount = f?.valueCurrency?.amount ?? f?.valueNumber;
	return amount === undefined ? undefined : amountToCents(amount);
}

function currencyOf(f: DocumentFieldOutput | undefined): string | undefined {
	const code = f?.valueCurrency?.currencyCode?.trim().toUpperCase();
	return code && /^[A-Z]{3}$/.test(code) ? code : undefined;
}

/** Weight or count only: this parser's unit field has never been mapped to `l`, so a litre line reads as `pieces` and scores as a unit miss. */
function unitOf(f: DocumentFieldOutput | undefined): "kg" | "pieces" {
	const raw = text(f)?.toLowerCase() ?? "";
	return /^(kg|kgs|kilogram|kilograms|quilo|quilos)$/.test(raw)
		? "kg"
		: "pieces";
}

/**
 * `TransactionDate` is a plain `YYYY-MM-DD` and `TransactionTime` a separate
 * `hh:mm:ss`; the canonical contract wants them as one timestamp. A receipt
 * whose time the service did not read gets midnight — the same thing gold
 * records for a receipt that prints no time.
 */
function timestampOf(
	date: DocumentFieldOutput | undefined,
	time: DocumentFieldOutput | undefined,
): string {
	const day = date?.valueDate?.trim();
	if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return UNKNOWN_TIMESTAMP;
	const clock = time?.valueTime?.trim();
	const hhmmss =
		clock && /^\d{2}:\d{2}:\d{2}$/.test(clock) ? clock : "00:00:00";
	return `${day}T${hhmmss}`;
}

/**
 * Throws (`ZodError`, or a plain `Error` when the response carries no receipt
 * at all) rather than returning a half-receipt — `azure-client.ts` turns that
 * into a typed schema hard failure, exactly like a model returning
 * unparseable JSON.
 */
export function mapAzureReceipt(result: AnalyzeResultOutput): CanonicalReceipt {
	const document = result.documents?.find((d) =>
		RECEIPT_DOC_TYPES.test(d.docType),
	);
	if (!document) {
		throw new Error(
			`no receipt document in the analyze result (docTypes: ${result.documents?.map((d) => d.docType).join(", ") || "none"})`,
		);
	}

	const fields = document.fields;
	const totalField = field(fields, "Total");
	const itemFields = field(fields, "Items")?.valueArray ?? [];

	const items = itemFields.map((item) => {
		const object = item.valueObject;
		const totalPrice = field(object, "TotalPrice");
		const net = cents(totalPrice) ?? 0;
		return {
			rawName: text(field(object, "Description")) ?? UNKNOWN_TEXT,
			quantity: field(object, "Quantity")?.valueNumber ?? null,
			unit: unitOf(field(object, "QuantityUnit")),
			unitPriceCents: cents(field(object, "Price")) ?? null,
			// net-only convention: the service reports one price per line, so
			// gross is that price and the discount is filler `fields.ts` never
			// scores. See `discountConvention` on the adapter.
			grossPriceCents: net,
			discountCents: 0,
			totalPriceCents: net,
			taxClass: UNKNOWN_TEXT,
			taxRatePercent: 0,
			storeProductCode: text(field(object, "ProductCode")),
			currencyCode: currencyOf(totalPrice),
		};
	});

	const currency =
		currencyOf(totalField) ??
		items.find((item) => item.currencyCode !== undefined)?.currencyCode ??
		UNKNOWN_CURRENCY;

	return canonicalReceiptSchema.parse({
		store: {
			name: text(field(fields, "MerchantName")) ?? UNKNOWN_TEXT,
			address: text(field(fields, "MerchantAddress")) ?? UNKNOWN_TEXT,
		},
		transactionDate: timestampOf(
			field(fields, "TransactionDate"),
			field(fields, "TransactionTime"),
		),
		currency,
		receiptKind: UNKNOWN_RECEIPT_KIND,
		pantryRelevant: false,
		totalPaidCents: cents(totalField) ?? 0,
		// The per-line currency was only carried this far to resolve the
		// receipt's; the canonical line schema is `.strict()` and has no slot
		// for it.
		items: items.map(({ currencyCode: _currencyCode, ...line }) => line),
	});
}
