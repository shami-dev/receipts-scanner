import type {
	AnalyzeResultOutput,
	DocumentFieldOutput,
} from "@azure-rest/ai-document-intelligence";
import { describe, expect, it } from "vitest";
import { mapAzureReceipt } from "./azure-map";
import {
	UNKNOWN_CURRENCY,
	UNKNOWN_TEXT,
	UNKNOWN_TIMESTAMP,
} from "./doc-parser";

function currency(amount: number, code = "EUR"): DocumentFieldOutput {
	return {
		type: "currency",
		valueCurrency: { amount, currencyCode: code },
		content: String(amount),
	};
}

function string(value: string): DocumentFieldOutput {
	return { type: "string", valueString: value, content: value };
}

function item(
	fields: Record<string, DocumentFieldOutput>,
): DocumentFieldOutput {
	return { type: "object", valueObject: fields };
}

/** Shaped like a real `prebuilt-receipt` response, trimmed to the fields the mapper reads. */
function analyzeResult(
	fields: Record<string, DocumentFieldOutput>,
	pages = 1,
): AnalyzeResultOutput {
	return {
		apiVersion: "2024-11-30",
		modelId: "prebuilt-receipt",
		stringIndexType: "textElements",
		content: "",
		pages: Array.from({ length: pages }, (_, i) => ({
			pageNumber: i + 1,
			spans: [],
		})),
		documents: [
			{ docType: "receipt.retailMeal", spans: [], confidence: 0.9, fields },
		],
	} as unknown as AnalyzeResultOutput;
}

const fullReceipt = analyzeResult({
	MerchantName: string("Loja Teste"),
	MerchantAddress: {
		type: "address",
		content: "Rua Um 1, Lisboa",
		valueAddress: { road: "Rua Um", houseNumber: "1", city: "Lisboa" },
	},
	TransactionDate: { type: "date", valueDate: "2026-01-27" },
	TransactionTime: { type: "time", valueTime: "14:32:07" },
	Total: currency(4.5),
	Items: {
		type: "array",
		valueArray: [
			item({
				Description: string("ARROZ AGULHA"),
				Quantity: { type: "number", valueNumber: 2 },
				QuantityUnit: string("un"),
				Price: currency(1.25),
				TotalPrice: currency(2.5),
				ProductCode: string("4711"),
			}),
			item({
				Description: string("BANANA"),
				Quantity: { type: "number", valueNumber: 0.652 },
				QuantityUnit: string("kg"),
				Price: currency(1.99),
				TotalPrice: currency(2.0),
			}),
		],
	},
});

describe("mapAzureReceipt", () => {
	it("maps a receipt into the canonical contract", () => {
		const receipt = mapAzureReceipt(fullReceipt);

		expect(receipt.store).toEqual({
			name: "Loja Teste",
			address: "Rua Um 1, Lisboa",
		});
		expect(receipt.transactionDate).toBe("2026-01-27T14:32:07");
		expect(receipt.currency).toBe("EUR");
		expect(receipt.totalPaidCents).toBe(450);
		expect(receipt.items).toHaveLength(2);
	});

	it("keeps money in integer cents", () => {
		const [first] = mapAzureReceipt(fullReceipt).items;
		expect(first.totalPriceCents).toBe(250);
		expect(first.unitPriceCents).toBe(125);
	});

	it("fills gross and discount from the single net price the service reports", () => {
		// net-only convention: `fields.ts` scores neither, and this shape keeps
		// the per-VAT-class oracle from flagging a line the service read fine.
		const [first] = mapAzureReceipt(fullReceipt).items;
		expect(first.grossPriceCents).toBe(first.totalPriceCents);
		expect(first.discountCents).toBe(0);
	});

	it("reads only kg as a weight; every other printed unit is a count", () => {
		const [pieces, kilos] = mapAzureReceipt(fullReceipt).items;
		expect(pieces.unit).toBe("pieces");
		expect(kilos.unit).toBe("kg");
	});

	it("carries the product code across but claims no EAN", () => {
		const [first] = mapAzureReceipt(fullReceipt).items;
		expect(first.storeProductCode).toBe("4711");
		expect(first.ean).toBeUndefined();
	});

	it("defaults a missing time to midnight rather than dropping the date", () => {
		const receipt = mapAzureReceipt(
			analyzeResult({
				TransactionDate: { type: "date", valueDate: "2026-01-27" },
				Total: currency(1),
				Items: {
					type: "array",
					valueArray: [
						item({ Description: string("X"), TotalPrice: currency(1) }),
					],
				},
			}),
		);
		expect(receipt.transactionDate).toBe("2026-01-27T00:00:00");
	});

	it("uses sentinels, never a plausible guess, for what the service did not return", () => {
		const receipt = mapAzureReceipt(
			analyzeResult({
				Items: {
					type: "array",
					valueArray: [
						item({
							TotalPrice: { type: "currency", valueCurrency: { amount: 1 } },
						}),
					],
				},
			}),
		);
		expect(receipt.store.name).toBe(UNKNOWN_TEXT);
		expect(receipt.store.address).toBe(UNKNOWN_TEXT);
		expect(receipt.transactionDate).toBe(UNKNOWN_TIMESTAMP);
		// Never "EUR" just because every receipt in this corpus is priced in euros.
		expect(receipt.currency).toBe(UNKNOWN_CURRENCY);
		expect(receipt.totalPaidCents).toBe(0);
	});

	it("falls back to a line's currency when the total carries none", () => {
		const receipt = mapAzureReceipt(
			analyzeResult({
				Total: { type: "currency", valueCurrency: { amount: 1 } },
				Items: {
					type: "array",
					valueArray: [
						item({ Description: string("X"), TotalPrice: currency(1, "GBP") }),
					],
				},
			}),
		);
		expect(receipt.currency).toBe("GBP");
	});

	it("throws when the response carries no receipt document", () => {
		expect(() =>
			mapAzureReceipt({
				...analyzeResult({}),
				documents: [],
			} as AnalyzeResultOutput),
		).toThrow(/no receipt document/);
	});

	it("throws when the receipt has no line items at all", () => {
		// A receipt with zero lines is a failed extraction, not an empty basket.
		expect(() =>
			mapAzureReceipt(analyzeResult({ Total: currency(1) })),
		).toThrow();
	});
});
