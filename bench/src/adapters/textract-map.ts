/**
 * AWS Textract `AnalyzeExpense` → `CanonicalReceipt`.
 *
 * Like `azure-map.ts` this mapper *is* the adapter's tunable surface — the
 * API takes no prompt. It is the lossier of the two: Textract returns every
 * value as raw page text (see `textract-parse.ts`), reports no unit, no
 * per-line tax and no time of day, and its `LineItemGroups` are tables it
 * found rather than a receipt's item list, so all groups are flattened in
 * document order.
 *
 * Field types used here are Textract's own normalized `Type.Text` labels.
 * `EXPENSE_ROW` (the whole row as one string) is deliberately ignored: it
 * duplicates the parsed fields and re-parsing it would be a second, worse
 * reading of the same line.
 */

import type {
	AnalyzeExpenseCommandOutput,
	ExpenseDocument,
	ExpenseField,
} from "@aws-sdk/client-textract";
import { type CanonicalReceipt, canonicalReceiptSchema } from "../schema";
import {
	UNKNOWN_CURRENCY,
	UNKNOWN_RECEIPT_KIND,
	UNKNOWN_TEXT,
	UNKNOWN_TIMESTAMP,
} from "./doc-parser";
import {
	parseAmountToCents,
	parseQuantity,
	parseReceiptDate,
} from "./textract-parse";

export const TEXTRACT_MAP_VERSION = "v1";

function byType(
	fields: ExpenseField[] | undefined,
	...types: string[]
): ExpenseField | undefined {
	for (const type of types) {
		const found = fields?.find(
			(f) => f.Type?.Text?.toUpperCase() === type && f.ValueDetection?.Text,
		);
		if (found) return found;
	}
	return undefined;
}

function text(field: ExpenseField | undefined): string | undefined {
	return field?.ValueDetection?.Text?.trim() || undefined;
}

function cents(field: ExpenseField | undefined): number | undefined {
	const raw = text(field);
	return raw === undefined ? undefined : parseAmountToCents(raw);
}

/** Textract attaches a resolved ISO code to the monetary values it recognizes, when it recognizes one. */
function currencyOf(
	...fields: (ExpenseField | undefined)[]
): string | undefined {
	for (const field of fields) {
		const code = field?.Currency?.Code?.trim().toUpperCase();
		if (code && /^[A-Z]{3}$/.test(code)) return code;
	}
	return undefined;
}

/**
 * `INVOICE_RECEIPT_DATE` is a date with no companion time field, so every
 * receipt lands at midnight and the adapter declares `dateGranularity: "day"`
 * — scoring then compares the date half only, rather than marking a correctly
 * read date wrong over a timestamp the API never offered.
 */
function timestampOf(field: ExpenseField | undefined): string {
	const raw = text(field);
	const day = raw === undefined ? undefined : parseReceiptDate(raw);
	return day === undefined ? UNKNOWN_TIMESTAMP : `${day}T00:00:00`;
}

function mapLineItems(document: ExpenseDocument) {
	return (document.LineItemGroups ?? []).flatMap((group) =>
		(group.LineItems ?? []).map((lineItem) => {
			const fields = lineItem.LineItemExpenseFields;
			const quantityText = text(byType(fields, "QUANTITY"));
			const net = cents(byType(fields, "PRICE")) ?? 0;
			return {
				rawName: text(byType(fields, "ITEM")) ?? UNKNOWN_TEXT,
				quantity:
					quantityText === undefined
						? null
						: (parseQuantity(quantityText) ?? null),
				// No unit anywhere in the expense schema — `unit` is one of this
				// adapter's not-attempted fields, and this value is filler.
				unit: "pieces" as const,
				unitPriceCents: cents(byType(fields, "UNIT_PRICE")) ?? null,
				// net-only: one price per line, gross/discount are unscored filler.
				grossPriceCents: net,
				discountCents: 0,
				totalPriceCents: net,
				taxClass: UNKNOWN_TEXT,
				taxRatePercent: 0,
				storeProductCode: text(byType(fields, "PRODUCT_CODE")),
			};
		}),
	);
}

/**
 * Throws (`ZodError`, or a plain `Error` when the response carries no expense
 * document) rather than returning a half-receipt — `textract-client.ts` turns
 * that into a typed schema hard failure.
 */
export function mapTextractReceipt(
	output: AnalyzeExpenseCommandOutput,
): CanonicalReceipt {
	const document = output.ExpenseDocuments?.[0];
	if (!document) {
		throw new Error("no expense document in the AnalyzeExpense response");
	}

	const summary = document.SummaryFields;
	const totalField = byType(summary, "TOTAL", "AMOUNT_PAID");
	const items = mapLineItems(document);

	return canonicalReceiptSchema.parse({
		store: {
			name: text(byType(summary, "VENDOR_NAME", "NAME")) ?? UNKNOWN_TEXT,
			address:
				text(byType(summary, "VENDOR_ADDRESS", "ADDRESS")) ?? UNKNOWN_TEXT,
		},
		transactionDate: timestampOf(byType(summary, "INVOICE_RECEIPT_DATE")),
		currency:
			currencyOf(totalField, byType(summary, "SUBTOTAL")) ?? UNKNOWN_CURRENCY,
		receiptKind: UNKNOWN_RECEIPT_KIND,
		pantryRelevant: false,
		totalPaidCents: cents(totalField) ?? 0,
		items,
	});
}
