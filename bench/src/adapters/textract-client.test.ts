import type { AnalyzeExpenseCommandOutput } from "@aws-sdk/client-textract";
import { describe, expect, it } from "vitest";
import type { PricingTable } from "../pricing";
import {
	type AnalyzeExpenseFn,
	callTextractExtraction,
} from "./textract-client";

const MODEL = "analyze-expense";

const pricing: PricingTable = {
	retrievedAt: "2026-08-25",
	source: "test",
	models: { [MODEL]: { perPageUsd: 0.01 } },
};

function output(pages: number): AnalyzeExpenseCommandOutput {
	return {
		$metadata: {},
		DocumentMetadata: { Pages: pages },
		ExpenseDocuments: [
			{
				SummaryFields: [
					{
						Type: { Text: "TOTAL" },
						ValueDetection: { Text: "1,29" },
						Currency: { Code: "EUR" },
					},
				],
				LineItemGroups: [
					{
						LineItems: [
							{
								LineItemExpenseFields: [
									{ Type: { Text: "ITEM" }, ValueDetection: { Text: "AGUA" } },
									{ Type: { Text: "PRICE" }, ValueDetection: { Text: "1,29" } },
								],
							},
						],
					},
				],
			},
		],
	} as AnalyzeExpenseCommandOutput;
}

const analyzeOnePage: AnalyzeExpenseFn = async () => output(1);

describe("callTextractExtraction", () => {
	it("hands the prepared bytes straight to the API", async () => {
		let seen: Uint8Array | undefined;
		await callTextractExtraction(
			async (bytes) => {
				seen = bytes;
				return output(1);
			},
			MODEL,
			new Uint8Array([1, 2, 3]),
			pricing,
		);
		expect(seen).toEqual(new Uint8Array([1, 2, 3]));
	});

	it("returns a mapped receipt and keeps the raw response for replay", async () => {
		const result = await callTextractExtraction(
			analyzeOnePage,
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt?.totalPaidCents).toBe(129);
		expect(result.failure).toBeUndefined();
		expect(result.raw).toMatchObject({ DocumentMetadata: { Pages: 1 } });
	});

	it("bills per page, counting the pages the API reported", async () => {
		const result = await callTextractExtraction(
			async () => output(2),
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.usage?.pages).toBe(2);
		expect(result.usage?.costUsd).toBeCloseTo(0.02);
		expect(result.usage?.inputTokens).toBeUndefined();
	});

	it("leaves cost undefined — never zero — for an unpriced model", async () => {
		const result = await callTextractExtraction(
			analyzeOnePage,
			"analyze-expense-v2",
			new Uint8Array([1]),
			pricing,
		);
		expect(result.usage?.costUsd).toBeUndefined();
	});

	it("classifies a thrown AWS error as a transport failure instead of throwing", async () => {
		const result = await callTextractExtraction(
			async () => {
				throw new Error("UnsupportedDocumentException");
			},
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure).toEqual({
			kind: "transport",
			message: "UnsupportedDocumentException",
		});
	});

	it("classifies an unmappable response as a schema failure, keeping usage", async () => {
		const result = await callTextractExtraction(
			async () =>
				({
					$metadata: {},
					DocumentMetadata: { Pages: 1 },
					ExpenseDocuments: [],
				}) as AnalyzeExpenseCommandOutput,
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
		expect(result.usage?.pages).toBe(1);
	});
});
