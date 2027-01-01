import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadPricing } from "../pricing";
import type { ResponsesParseFn } from "./openai-client";
import {
	acceptsTemperature,
	callExtraction,
	imageContent,
	supportsOriginalDetail,
	supportsReasoningEffort,
	supportsVerbosity,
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
}

function fakeResponsesParse(
	build: (
		params: Parameters<ResponsesParseFn>[0],
	) => Partial<Awaited<ReturnType<ResponsesParseFn>>>,
): ResponsesParseFn {
	return async (params) =>
		({
			id: "resp-fake",
			object: "response",
			created_at: 0,
			model: params.model,
			output: [],
			output_parsed: null,
			...build(params),
		}) as Awaited<ReturnType<ResponsesParseFn>>;
}

const imageInput = [
	imageContent(new Uint8Array([1, 2, 3]), "image/jpeg", "gpt-4o-2024-11-20"),
];

describe("callExtraction", () => {
	it("maps a well-formed parsed response into a receipt, carrying usage and cost", async () => {
		const responsesParse = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "output_text",
							text: JSON.stringify(validRawReceipt()),
							annotations: [],
							parsed: validRawReceipt(),
						},
					],
				},
			],
			output_parsed: validRawReceipt(),
			usage: {
				input_tokens: 1000,
				output_tokens: 200,
				total_tokens: 1200,
				input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
				output_tokens_details: { reasoning_tokens: 0 },
			},
		}));

		const result = await callExtraction(
			responsesParse,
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
		const responsesParse: ResponsesParseFn = async () => {
			throw new Error("socket hang up");
		};
		const result = await callExtraction(
			responsesParse,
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
		const responsesParse: ResponsesParseFn = async () => {
			throw new z.ZodError([
				{ code: "custom", message: "bad shape", path: ["items", 0, "rawName"] },
			]);
		};
		const result = await callExtraction(
			responsesParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
	});

	it("classifies an explicit refusal", async () => {
		const responsesParse = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "refusal",
							refusal: "I can't help with that.",
						},
					],
				},
			],
			output_parsed: null,
		}));
		const result = await callExtraction(
			responsesParse,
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
		const responsesParse = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "output_text",
							text: "",
							annotations: [],
							parsed: null,
						},
					],
				},
			],
			output_parsed: null,
		}));
		const result = await callExtraction(
			responsesParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("invalid-json");
	});

	it("classifies no message in the response output as invalid-json", async () => {
		const responsesParse = fakeResponsesParse(() => ({
			output: [],
			output_parsed: null,
		}));
		const result = await callExtraction(
			responsesParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("invalid-json");
	});

	it("leaves costUsd undefined for a model with no pricing entry, without throwing", async () => {
		const responsesParse = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "output_text",
							text: JSON.stringify(validRawReceipt()),
							annotations: [],
							parsed: validRawReceipt(),
						},
					],
				},
			],
			output_parsed: validRawReceipt(),
			usage: {
				input_tokens: 10,
				output_tokens: 5,
				total_tokens: 15,
				input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
				output_tokens_details: { reasoning_tokens: 0 },
			},
		}));
		const result = await callExtraction(
			responsesParse,
			"gpt-5.6-luna-nonexistent",
			"p",
			imageInput,
			pricing,
		);
		expect(result.receipt).not.toBeNull();
		expect(result.usage?.costUsd).toBeUndefined();
	});

	it("forwards reasoningEffort and verbosity into the responsesParse params", async () => {
		let captured: Parameters<ResponsesParseFn>[0] | undefined;
		const inner = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "output_text",
							text: JSON.stringify(validRawReceipt()),
							annotations: [],
							parsed: validRawReceipt(),
						},
					],
				},
			],
			output_parsed: validRawReceipt(),
		}));
		const responsesParse: ResponsesParseFn = async (params) => {
			captured = params;
			return inner(params);
		};

		await callExtraction(
			responsesParse,
			"gpt-5.6-luna",
			"p",
			imageInput,
			pricing,
			"low",
			"medium",
		);

		expect(captured?.reasoningEffort).toBe("low");
		expect(captured?.verbosity).toBe("medium");
	});

	it("leaves reasoningEffort and verbosity undefined in the params when not passed", async () => {
		let captured: Parameters<ResponsesParseFn>[0] | undefined;
		const inner = fakeResponsesParse(() => ({
			output: [
				{
					id: "msg-1",
					type: "message",
					role: "assistant",
					status: "completed",
					content: [
						{
							type: "output_text",
							text: JSON.stringify(validRawReceipt()),
							annotations: [],
							parsed: validRawReceipt(),
						},
					],
				},
			],
			output_parsed: validRawReceipt(),
		}));
		const responsesParse: ResponsesParseFn = async (params) => {
			captured = params;
			return inner(params);
		};

		await callExtraction(
			responsesParse,
			"gpt-4o-2024-11-20",
			"p",
			imageInput,
			pricing,
		);

		expect(captured?.reasoningEffort).toBeUndefined();
		expect(captured?.verbosity).toBeUndefined();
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

describe("supportsOriginalDetail", () => {
	it("allows the gpt-5.4/5.5/5.6 families", () => {
		expect(supportsOriginalDetail("gpt-5.4-2026-03-05")).toBe(true);
		expect(supportsOriginalDetail("gpt-5.4-mini-2026-03-17")).toBe(true);
		expect(supportsOriginalDetail("gpt-5.4-nano-2026-03-17")).toBe(true);
		expect(supportsOriginalDetail("gpt-5.5-2026-04-23")).toBe(true);
		expect(supportsOriginalDetail("gpt-5.6-luna")).toBe(true);
	});

	it("refuses gpt-4o and other models the type doesn't define it for", () => {
		expect(supportsOriginalDetail("gpt-4o-2024-11-20")).toBe(false);
		expect(supportsOriginalDetail("gpt-4o-mini-2024-07-18")).toBe(false);
		expect(supportsOriginalDetail("gpt-5-2025-08-07")).toBe(false);
		expect(supportsOriginalDetail("o3")).toBe(false);
	});
});

describe("supportsReasoningEffort", () => {
	it("allows the reasoning-era families", () => {
		expect(supportsReasoningEffort("gpt-5.6-luna")).toBe(true);
		expect(supportsReasoningEffort("gpt-5.4-2026-03-05")).toBe(true);
		expect(supportsReasoningEffort("gpt-5.5-2026-04-23")).toBe(true);
		expect(supportsReasoningEffort("o3")).toBe(true);
	});

	it("refuses older chat models", () => {
		expect(supportsReasoningEffort("gpt-4o-2024-11-20")).toBe(false);
		expect(supportsReasoningEffort("gpt-4o-mini-2024-07-18")).toBe(false);
	});
});

describe("supportsVerbosity", () => {
	it("allows the reasoning-era families", () => {
		expect(supportsVerbosity("gpt-5.6-luna")).toBe(true);
		expect(supportsVerbosity("gpt-5.4-2026-03-05")).toBe(true);
		expect(supportsVerbosity("o3")).toBe(true);
	});

	it("refuses older chat models", () => {
		expect(supportsVerbosity("gpt-4o-2024-11-20")).toBe(false);
	});
});

describe("imageContent", () => {
	it('requests "original" detail for models that support it', () => {
		const content = imageContent(
			new Uint8Array([1, 2, 3]),
			"image/jpeg",
			"gpt-5.4-2026-03-05",
		);
		expect(content.detail).toBe("original");
	});

	it('falls back to "auto" for models that don\'t', () => {
		const content = imageContent(
			new Uint8Array([1, 2, 3]),
			"image/jpeg",
			"gpt-4o-2024-11-20",
		);
		expect(content.detail).toBe("auto");
	});
});
