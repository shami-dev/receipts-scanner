import type { AnalyzeResultOutput } from "@azure-rest/ai-document-intelligence";
import { describe, expect, it } from "vitest";
import type { PricingTable } from "../pricing";
import {
	type AnalyzeFn,
	callAzureExtraction,
	parseAzureModel,
} from "./azure-client";

const MODEL = "prebuilt-receipt@2024-11-30";

const pricing: PricingTable = {
	retrievedAt: "2026-08-25",
	source: "test",
	models: { [MODEL]: { perPageUsd: 0.01 } },
};

function analyzeResult(pages: number): AnalyzeResultOutput {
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
			{
				docType: "receipt.retailMeal",
				spans: [],
				confidence: 0.9,
				fields: {
					MerchantName: { type: "string", valueString: "Loja" },
					TransactionDate: { type: "date", valueDate: "2026-01-27" },
					Total: {
						type: "currency",
						valueCurrency: { amount: 1.29, currencyCode: "EUR" },
					},
					Items: {
						type: "array",
						valueArray: [
							{
								type: "object",
								valueObject: {
									Description: { type: "string", valueString: "AGUA" },
									TotalPrice: {
										type: "currency",
										valueCurrency: { amount: 1.29, currencyCode: "EUR" },
									},
								},
							},
						],
					},
				},
			},
		],
	} as unknown as AnalyzeResultOutput;
}

const analyzeOnePage: AnalyzeFn = async () => analyzeResult(1);

describe("parseAzureModel", () => {
	it("splits the config's model string into model id and API version", () => {
		expect(parseAzureModel(MODEL)).toEqual({
			modelId: "prebuilt-receipt",
			apiVersion: "2024-11-30",
		});
	});

	it("refuses a model id with no API version — that is the thing being pinned", () => {
		expect(() => parseAzureModel("prebuilt-receipt")).toThrow(/apiVersion/);
	});
});

describe("callAzureExtraction", () => {
	it("passes the parsed model id and API version through to the service", async () => {
		let seen: Parameters<AnalyzeFn>[0] | undefined;
		await callAzureExtraction(
			async (params) => {
				seen = params;
				return analyzeResult(1);
			},
			MODEL,
			new Uint8Array([1, 2, 3]),
			pricing,
		);
		expect(seen?.modelId).toBe("prebuilt-receipt");
		expect(seen?.apiVersion).toBe("2024-11-30");
		expect(seen?.bytes).toEqual(new Uint8Array([1, 2, 3]));
	});

	it("returns a mapped receipt and keeps the raw response for replay", async () => {
		const result = await callAzureExtraction(
			analyzeOnePage,
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt?.totalPaidCents).toBe(129);
		expect(result.failure).toBeUndefined();
		expect(result.raw).toMatchObject({ modelId: "prebuilt-receipt" });
	});

	it("bills per page, counting the pages the service actually reported", async () => {
		const result = await callAzureExtraction(
			async () => analyzeResult(3),
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.usage?.pages).toBe(3);
		expect(result.usage?.costUsd).toBeCloseTo(0.03);
		expect(result.usage?.inputTokens).toBeUndefined();
	});

	it("leaves cost undefined — never zero — for an unpriced model", async () => {
		const result = await callAzureExtraction(
			analyzeOnePage,
			"prebuilt-receipt@2099-01-01",
			new Uint8Array([1]),
			pricing,
		);
		expect(result.usage?.costUsd).toBeUndefined();
	});

	it("classifies a thrown service error as a transport failure instead of throwing", async () => {
		const result = await callAzureExtraction(
			async () => {
				throw new Error("InvalidRequest: file is too large");
			},
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure).toEqual({
			kind: "transport",
			message: "InvalidRequest: file is too large",
		});
	});

	it("classifies an unmappable response as a schema failure, keeping usage", async () => {
		const result = await callAzureExtraction(
			async () =>
				({ ...analyzeResult(2), documents: [] }) as AnalyzeResultOutput,
			MODEL,
			new Uint8Array([1]),
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
		// The pages were billed whether or not the mapping worked.
		expect(result.usage?.pages).toBe(2);
	});
});
