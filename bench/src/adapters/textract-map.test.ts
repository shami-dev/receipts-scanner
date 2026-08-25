import type {
	AnalyzeExpenseCommandOutput,
	ExpenseField,
} from "@aws-sdk/client-textract";
import { describe, expect, it } from "vitest";
import {
	UNKNOWN_CURRENCY,
	UNKNOWN_TEXT,
	UNKNOWN_TIMESTAMP,
} from "./doc-parser";
import { mapTextractReceipt } from "./textract-map";

function expenseField(
	type: string,
	value: string,
	currencyCode?: string,
): ExpenseField {
	return {
		Type: { Text: type, Confidence: 99 },
		ValueDetection: { Text: value, Confidence: 99 },
		...(currencyCode ? { Currency: { Code: currencyCode } } : {}),
	};
}

function output(
	summary: ExpenseField[],
	lineItems: ExpenseField[][],
	pages = 1,
): AnalyzeExpenseCommandOutput {
	return {
		$metadata: {},
		DocumentMetadata: { Pages: pages },
		ExpenseDocuments: [
			{
				ExpenseIndex: 1,
				SummaryFields: summary,
				LineItemGroups: [
					{
						LineItemGroupIndex: 1,
						LineItems: lineItems.map((fields) => ({
							LineItemExpenseFields: fields,
						})),
					},
				],
			},
		],
	} as AnalyzeExpenseCommandOutput;
}

const fullReceipt = output(
	[
		expenseField("VENDOR_NAME", "Loja Teste"),
		expenseField("VENDOR_ADDRESS", "Rua Um 1, Lisboa"),
		expenseField("INVOICE_RECEIPT_DATE", "27/01/2026"),
		expenseField("TOTAL", "€4,50", "EUR"),
	],
	[
		[
			expenseField("ITEM", "ARROZ AGULHA"),
			expenseField("QUANTITY", "2"),
			expenseField("UNIT_PRICE", "1,25"),
			expenseField("PRICE", "2,50"),
			expenseField("PRODUCT_CODE", "4711"),
			expenseField("EXPENSE_ROW", "ARROZ AGULHA 2 1,25 2,50"),
		],
		[
			expenseField("ITEM", "BANANA"),
			expenseField("QUANTITY", "0,652"),
			expenseField("PRICE", "2,00"),
		],
	],
);

describe("mapTextractReceipt", () => {
	it("maps a receipt into the canonical contract", () => {
		const receipt = mapTextractReceipt(fullReceipt);
		expect(receipt.store).toEqual({
			name: "Loja Teste",
			address: "Rua Um 1, Lisboa",
		});
		expect(receipt.currency).toBe("EUR");
		expect(receipt.totalPaidCents).toBe(450);
		expect(receipt.items).toHaveLength(2);
	});

	it("lands the date at midnight, since the API has no time field at all", () => {
		expect(mapTextractReceipt(fullReceipt).transactionDate).toBe(
			"2026-01-27T00:00:00",
		);
	});

	it("parses the money it read off the page into integer cents", () => {
		const [first] = mapTextractReceipt(fullReceipt).items;
		expect(first.totalPriceCents).toBe(250);
		expect(first.unitPriceCents).toBe(125);
		expect(first.quantity).toBe(2);
	});

	it("reads a weighed quantity's three decimals as decimals", () => {
		const [, second] = mapTextractReceipt(fullReceipt).items;
		expect(second.quantity).toBeCloseTo(0.652);
	});

	it("fills gross and discount from the single net price the API reports", () => {
		const [first] = mapTextractReceipt(fullReceipt).items;
		expect(first.grossPriceCents).toBe(first.totalPriceCents);
		expect(first.discountCents).toBe(0);
	});

	it("ignores EXPENSE_ROW rather than re-parsing a line it already has fields for", () => {
		const [first] = mapTextractReceipt(fullReceipt).items;
		expect(first.rawName).toBe("ARROZ AGULHA");
	});

	it("flattens every line-item group in document order", () => {
		const multiGroup = {
			...fullReceipt,
			ExpenseDocuments: [
				{
					SummaryFields: [expenseField("TOTAL", "2,00", "EUR")],
					LineItemGroups: [
						{
							LineItemGroupIndex: 1,
							LineItems: [
								{
									LineItemExpenseFields: [
										expenseField("ITEM", "A"),
										expenseField("PRICE", "1,00"),
									],
								},
							],
						},
						{
							LineItemGroupIndex: 2,
							LineItems: [
								{
									LineItemExpenseFields: [
										expenseField("ITEM", "B"),
										expenseField("PRICE", "1,00"),
									],
								},
							],
						},
					],
				},
			],
		} as AnalyzeExpenseCommandOutput;
		expect(mapTextractReceipt(multiGroup).items.map((i) => i.rawName)).toEqual([
			"A",
			"B",
		]);
	});

	it("uses sentinels, never a plausible guess, for what the API did not return", () => {
		const sparse = output(
			[],
			[[expenseField("ITEM", "X"), expenseField("PRICE", "1,00")]],
		);
		const receipt = mapTextractReceipt(sparse);
		expect(receipt.store.name).toBe(UNKNOWN_TEXT);
		expect(receipt.transactionDate).toBe(UNKNOWN_TIMESTAMP);
		// Never "EUR" just because every receipt in this corpus is priced in euros.
		expect(receipt.currency).toBe(UNKNOWN_CURRENCY);
		expect(receipt.totalPaidCents).toBe(0);
	});

	it("falls back from TOTAL to AMOUNT_PAID, and from VENDOR_ADDRESS to ADDRESS", () => {
		const receipt = mapTextractReceipt(
			output(
				[
					expenseField("AMOUNT_PAID", "3,00", "EUR"),
					expenseField("ADDRESS", "Rua Dois"),
				],
				[[expenseField("ITEM", "X"), expenseField("PRICE", "3,00")]],
			),
		);
		expect(receipt.totalPaidCents).toBe(300);
		expect(receipt.store.address).toBe("Rua Dois");
	});

	it("throws when the response carries no expense document", () => {
		expect(() =>
			mapTextractReceipt({
				$metadata: {},
				ExpenseDocuments: [],
			} as AnalyzeExpenseCommandOutput),
		).toThrow(/no expense document/);
	});

	it("throws when the receipt has no line items at all", () => {
		expect(() =>
			mapTextractReceipt(output([expenseField("TOTAL", "1,00")], [])),
		).toThrow();
	});
});
