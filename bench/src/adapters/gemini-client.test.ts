import type { GenerateContentResponse } from "@google/genai";
import { describe, expect, it } from "vitest";
import type { PricingTable } from "../pricing";
import { extractRequestText } from "../prompt";
import {
	callGeminiExtraction,
	type GenerateContentFn,
	imagePart,
} from "./gemini-client";

const receiptJson = {
	store: { name: "Loja Sintetica", address: "Rua Ficticia 1, Lisboa" },
	transactionDate: "2026-03-04T17:45:00",
	currency: "EUR",
	receiptKind: "grocery",
	pantryRelevant: true,
	totalPaidCents: 100,
	totalSavingsCents: null,
	loyaltySavingsCents: null,
	reportedSavingsCents: null,
	basketDiscountCents: null,
	cardBalanceUsedCents: null,
	amountDueCents: null,
	items: [
		{
			rawName: "PRODUTO ALFA",
			quantity: 1,
			unit: "pieces",
			unitPriceCents: 100,
			grossPriceCents: 100,
			discountCents: 0,
			totalPriceCents: 100,
			taxClass: "A",
			taxRatePercent: 23,
			storeSection: null,
			storeProductCode: null,
			ean: null,
			originalUnitPriceCents: null,
			loyaltyDiscountCents: null,
			discountPercent: null,
			lineKind: null,
			isDeposit: false,
		},
	],
};

function response(
	overrides: Partial<GenerateContentResponse> = {},
): GenerateContentResponse {
	return {
		text: JSON.stringify(receiptJson),
		candidates: [
			{ finishReason: "STOP", content: { role: "model", parts: [] } },
		],
		usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500 },
		...overrides,
	} as unknown as GenerateContentResponse;
}

const pricing: PricingTable = {
	retrievedAt: "2026-08-25",
	source: "test",
	models: {
		"gemini-test": { inputPerMTokUsd: 2, outputPerMTokUsd: 12 },
	},
};

describe("callGeminiExtraction", () => {
	it("parses the response text and prices the usage", async () => {
		const generateContent: GenerateContentFn = async () => response();
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"prompt",
			[],
			pricing,
		);

		expect(result.failure).toBeUndefined();
		expect(result.receipt?.items[0]?.rawName).toBe("PRODUTO ALFA");
		expect(result.receipt?.items[0]?.ean).toBeUndefined();
		expect(result.usage?.costUsd).toBeCloseTo(0.008);
	});

	it("sends the system instruction and requests a JSON schema response", async () => {
		let seen: Parameters<GenerateContentFn>[0] | undefined;
		const generateContent: GenerateContentFn = async (params) => {
			seen = params;
			return response();
		};
		await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"the prompt",
			[],
		);

		expect(seen?.systemInstruction).toBe("the prompt");
		expect(seen?.contents[0]?.parts?.[0]).toEqual({
			text: extractRequestText(),
		});
	});

	it("classifies a safety refusal as a hard failure, not an empty receipt", async () => {
		const generateContent: GenerateContentFn = async () =>
			response({
				text: undefined,
				candidates: [
					{ finishReason: "SAFETY", content: { role: "model", parts: [] } },
				],
			} as unknown as Partial<GenerateContentResponse>);
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"p",
			[],
		);

		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("refusal");
	});

	it("names max output tokens as the cause when generation was cut off", async () => {
		const generateContent: GenerateContentFn = async () =>
			response({
				text: undefined,
				candidates: [
					{ finishReason: "MAX_TOKENS", content: { role: "model", parts: [] } },
				],
			} as unknown as Partial<GenerateContentResponse>);
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"p",
			[],
		);

		expect(result.failure?.kind).toBe("invalid-json");
		expect(result.failure?.message).toContain("max output tokens");
	});

	it("classifies text that is not valid JSON without throwing", async () => {
		const generateContent: GenerateContentFn = async () =>
			response({ text: "not json" });
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"p",
			[],
		);

		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("invalid-json");
	});

	it("classifies a thrown transport error without throwing", async () => {
		const generateContent: GenerateContentFn = async () => {
			throw new Error("connection reset");
		};
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"p",
			[],
		);

		expect(result.failure).toEqual({
			kind: "transport",
			message: "connection reset",
		});
	});

	it("classifies JSON that does not fit the schema", async () => {
		const generateContent: GenerateContentFn = async () =>
			response({
				text: JSON.stringify({ ...receiptJson, totalPaidCents: "one euro" }),
			});
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-test",
			"p",
			[],
		);

		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
	});

	it("costs undefined for a model with no pinned price, never a guess", async () => {
		const generateContent: GenerateContentFn = async () => response();
		const result = await callGeminiExtraction(
			generateContent,
			"gemini-unpriced",
			"p",
			[],
			pricing,
		);

		expect(result.usage?.inputTokens).toBe(1000);
		expect(result.usage?.costUsd).toBeUndefined();
	});
});

describe("imagePart", () => {
	it("base64-encodes the bytes inline", () => {
		expect(imagePart(new Uint8Array([1, 2, 3]), "image/jpeg")).toEqual({
			inlineData: {
				mimeType: "image/jpeg",
				data: Buffer.from([1, 2, 3]).toString("base64"),
			},
		});
	});
});
