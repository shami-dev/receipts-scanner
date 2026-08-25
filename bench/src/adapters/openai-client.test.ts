import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadPricing } from "../pricing";
import type { ChatParseFn } from "./openai-client";
import {
	acceptsTemperature,
	callExtraction,
	imageContent,
} from "./openai-client";
import type { OpenAiReceipt } from "./openai-schema";

const pricing = loadPricing();

function validRawReceipt(): OpenAiReceipt {
	return {
		store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
		transactionDate: "2026-03-04T17:45:00",
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		totalPaidCents: 100,
		totalSavingsCents: null,
		loyaltySavingsCents: null,
		reportedSavingsCents: null,
		basketDiscountCents: null,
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
			},
		],
	};
}

function fakeChatParse(
	build: (
		params: Parameters<ChatParseFn>[0],
	) => Partial<Awaited<ReturnType<ChatParseFn>>>,
): ChatParseFn {
	return async (params) =>
		({
			id: "chatcmpl-fake",
			object: "chat.completion",
			created: 0,
			model: params.model,
			choices: [],
			...build(params),
		}) as Awaited<ReturnType<ChatParseFn>>;
}

const imageInput = [imageContent(new Uint8Array([1, 2, 3]), "image/jpeg")];

describe("callExtraction", () => {
	it("maps a well-formed parsed response into a receipt, carrying usage and cost", async () => {
		const chatParse = fakeChatParse(() => ({
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					logprobs: null,
					message: {
						role: "assistant",
						content: JSON.stringify(validRawReceipt()),
						refusal: null,
						parsed: validRawReceipt(),
					},
				},
			],
			usage: {
				prompt_tokens: 1000,
				completion_tokens: 200,
				total_tokens: 1200,
			},
		}));

		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"system prompt",
			imageInput,
			pricing,
		);

		expect(result.failure).toBeUndefined();
		expect(result.receipt?.store.name).toBe("LOJA SINTETICA");
		expect(result.usage?.inputTokens).toBe(1000);
		expect(result.usage?.outputTokens).toBe(200);
		expect(result.usage?.costUsd).toBeCloseTo(1000 * 2.5e-6 + 200 * 10e-6, 10);
		expect(result.latencyMs).toBeGreaterThanOrEqual(0);
	});

	it("classifies a thrown network error as a transport failure", async () => {
		const chatParse: ChatParseFn = async () => {
			throw new Error("socket hang up");
		};
		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure).toEqual({
			kind: "transport",
			message: "socket hang up",
		});
	});

	it("classifies a thrown ZodError (invalid structured output) as a schema failure", async () => {
		const chatParse: ChatParseFn = async () => {
			throw new z.ZodError([
				{ code: "custom", message: "bad shape", path: ["items", 0, "rawName"] },
			]);
		};
		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
	});

	it("classifies an explicit refusal", async () => {
		const chatParse = fakeChatParse(() => ({
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					logprobs: null,
					message: {
						role: "assistant",
						content: null,
						refusal: "I can't help with that.",
						parsed: null,
					},
				},
			],
		}));
		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure).toEqual({
			kind: "refusal",
			message: "I can't help with that.",
		});
	});

	it("classifies empty content with no parsed value as invalid-json", async () => {
		const chatParse = fakeChatParse(() => ({
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					logprobs: null,
					message: {
						role: "assistant",
						content: "",
						refusal: null,
						parsed: null,
					},
				},
			],
		}));
		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("invalid-json");
	});

	it("classifies no choices at all as invalid-json", async () => {
		const chatParse = fakeChatParse(() => ({ choices: [] }));
		const result = await callExtraction(
			chatParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("invalid-json");
	});

	it("leaves costUsd undefined for a model with no pricing entry, without throwing", async () => {
		const chatParse = fakeChatParse(() => ({
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					logprobs: null,
					message: {
						role: "assistant",
						content: JSON.stringify(validRawReceipt()),
						refusal: null,
						parsed: validRawReceipt(),
					},
				},
			],
			usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
		}));
		const result = await callExtraction(
			chatParse,
			"gpt-5.6-luna-nonexistent",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).not.toBeNull();
		expect(result.usage?.costUsd).toBeUndefined();
	});
});

describe("acceptsTemperature", () => {
	it("pins temperature on the chat models that allow it", () => {
		expect(acceptsTemperature("gpt-4o-2024-11-20")).toBe(true);
		expect(acceptsTemperature("gpt-4o-mini-2024-07-18")).toBe(true);
	});

	it("omits it on reasoning-era models, which reject anything but the default", () => {
		expect(acceptsTemperature("gpt-5.5-2026-04-23")).toBe(false);
		expect(acceptsTemperature("gpt-5-2025-08-07")).toBe(false);
		expect(acceptsTemperature("o3")).toBe(false);
	});
});
