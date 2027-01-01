import type { Message } from "@anthropic-ai/sdk/resources/messages";
import { describe, expect, it } from "vitest";
import type { PricingTable } from "../pricing";
import {
	callAnthropicExtraction,
	imageBlock,
	isSupportedImageMime,
	type MessageCreateFn,
	receiptTool,
	unwrapToolInput,
} from "./anthropic-client";

const receiptInput = {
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

function message(overrides: Partial<Message> = {}): Message {
	return {
		id: "msg_1",
		type: "message",
		role: "assistant",
		model: "claude-test-20260101",
		stop_reason: "tool_use",
		stop_sequence: null,
		usage: { input_tokens: 1000, output_tokens: 500 },
		content: [
			{
				type: "tool_use",
				id: "tu_1",
				name: "record_receipt",
				input: receiptInput,
			},
		],
		...overrides,
	} as Message;
}

const pricing: PricingTable = {
	retrievedAt: "2026-08-24",
	source: "test",
	models: {
		"claude-test-20260101": { inputPerMTokUsd: 3, outputPerMTokUsd: 15 },
	},
};

describe("callAnthropicExtraction", () => {
	it("maps a tool call into a canonical receipt and prices the usage", async () => {
		const create: MessageCreateFn = async () => message();
		const result = await callAnthropicExtraction(
			create,
			"claude-test-20260101",
			"prompt",
			[{ type: "text", text: "Extract this receipt." }],
			pricing,
		);

		expect(result.failure).toBeUndefined();
		expect(result.receipt?.items[0]?.rawName).toBe("PRODUTO ALFA");
		// nulls become absent, so the canonical schema's optionals stay optional
		expect(result.receipt?.items[0]?.ean).toBeUndefined();
		expect(result.usage?.costUsd).toBeCloseTo(0.0105);
	});

	it("forces the single receipt tool rather than hoping for JSON in prose", async () => {
		let seen: Parameters<MessageCreateFn>[0] | undefined;
		const create: MessageCreateFn = async (params) => {
			seen = params;
			return message();
		};
		await callAnthropicExtraction(create, "claude-test-20260101", "prompt", []);

		expect(seen?.tool_choice).toEqual({
			type: "tool",
			name: "record_receipt",
		});
		expect(seen?.system).toBe("prompt");
		// Sampling params are removed on current Claude models — sending one is a 400.
		expect(seen?.temperature).toBeUndefined();
	});

	it("classifies a refusal as a hard failure, not an empty receipt", async () => {
		const create: MessageCreateFn = async () =>
			message({ stop_reason: "refusal", content: [] });
		const result = await callAnthropicExtraction(
			create,
			"claude-test-20260101",
			"p",
			[],
		);

		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("refusal");
	});

	it("names max_tokens as the cause when the tool call never completed", async () => {
		const create: MessageCreateFn = async () =>
			message({ stop_reason: "max_tokens", content: [] });
		const result = await callAnthropicExtraction(
			create,
			"claude-test-20260101",
			"p",
			[],
		);

		expect(result.failure?.kind).toBe("invalid-json");
		expect(result.failure?.message).toContain("max_tokens");
	});

	it("classifies a thrown transport error without throwing", async () => {
		const create: MessageCreateFn = async () => {
			throw new Error("connection reset");
		};
		const result = await callAnthropicExtraction(
			create,
			"claude-test-20260101",
			"p",
			[],
		);

		expect(result.failure).toEqual({
			kind: "transport",
			message: "connection reset",
		});
	});

	it("classifies a tool call that does not fit the schema", async () => {
		const create: MessageCreateFn = async () =>
			message({
				content: [
					{
						type: "tool_use",
						id: "tu_1",
						name: "record_receipt",
						input: { ...receiptInput, totalPaidCents: "one euro" },
					},
				] as Message["content"],
			});
		const result = await callAnthropicExtraction(
			create,
			"claude-test-20260101",
			"p",
			[],
		);

		expect(result.receipt).toBeNull();
		expect(result.failure?.kind).toBe("schema");
	});

	it("costs undefined for a model with no pinned price, never a guess", async () => {
		const create: MessageCreateFn = async () => message();
		const result = await callAnthropicExtraction(
			create,
			"claude-unpriced-20260101",
			"p",
			[],
			pricing,
		);

		expect(result.usage?.inputTokens).toBe(1000);
		expect(result.usage?.costUsd).toBeUndefined();
	});
});

describe("receiptTool", () => {
	it("advertises a JSON Schema with every property required", () => {
		const schema = receiptTool()[0]?.input_schema as {
			required?: string[];
			properties?: Record<string, unknown>;
		};

		expect(schema.properties).toHaveProperty("items");
		expect(schema.required).toContain("totalPaidCents");
		expect(schema.required).toContain("totalSavingsCents");
	});
});

describe("image blocks", () => {
	it("accepts the mimes prep can emit and rejects the ones Anthropic cannot read", () => {
		expect(isSupportedImageMime("image/jpeg")).toBe(true);
		expect(isSupportedImageMime("image/png")).toBe(true);
		expect(isSupportedImageMime("image/heic")).toBe(false);
		expect(isSupportedImageMime("application/pdf")).toBe(false);
	});

	it("base64-encodes the bytes inline", () => {
		const block = imageBlock(new Uint8Array([1, 2, 3]), "image/jpeg");
		expect(block).toEqual({
			type: "image",
			source: {
				type: "base64",
				media_type: "image/jpeg",
				data: Buffer.from([1, 2, 3]).toString("base64"),
			},
		});
	});
});

describe("unwrapToolInput", () => {
	it("unwraps the { input: { ... } } shape Opus 5 sometimes produces", () => {
		expect(unwrapToolInput({ input: { store: "x" } })).toEqual({ store: "x" });
		expect(unwrapToolInput({ receipt: { store: "x" } })).toEqual({
			store: "x",
		});
	});

	it("leaves a normal payload alone", () => {
		const payload = { store: "x", items: [] };
		expect(unwrapToolInput(payload)).toBe(payload);
	});

	it("does not unwrap a legitimate single-key payload that is not a wrapper", () => {
		const payload = { items: [] };
		expect(unwrapToolInput(payload)).toBe(payload);
	});

	it("leaves a wrapper whose value is not an object alone, rather than losing it", () => {
		const payload = { input: "not a receipt" };
		expect(unwrapToolInput(payload)).toBe(payload);
	});
});
