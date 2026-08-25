import type { Message } from "@anthropic-ai/sdk/resources/messages";
import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import type { MessageCreateFn } from "./anthropic-client";
import { createAnthropicVisionAdapter } from "./anthropic-vision";

const jpeg: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1, 2, 3]),
	mime: "image/jpeg",
};

const pdf: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([1]),
	mime: "application/pdf",
	textLayer: "LOJA\nTOTAL 1,29",
};

const emptyMessage = {
	id: "m",
	type: "message",
	role: "assistant",
	model: "claude-test-20260101",
	stop_reason: "end_turn",
	stop_sequence: null,
	usage: { input_tokens: 1, output_tokens: 1 },
	content: [],
} as unknown as Message;

describe("anthropic-vision adapter", () => {
	it("accepts an image and rejects a pdf", () => {
		const adapter = createAnthropicVisionAdapter();
		expect(adapter.accepts(jpeg)).toBe(true);
		expect(adapter.accepts(pdf)).toBe(false);
	});

	it("rejects an image type Anthropic cannot read", () => {
		const adapter = createAnthropicVisionAdapter();
		expect(
			adapter.accepts({ ...jpeg, mime: "image/heic" } as PreparedInput),
		).toBe(false);
	});

	it("sends the prompt as the system message and the image inline", async () => {
		let seen: Parameters<MessageCreateFn>[0] | undefined;
		const adapter = createAnthropicVisionAdapter(async (params) => {
			seen = params;
			return emptyMessage;
		});
		await adapter.extract(jpeg, {
			model: "claude-test-20260101",
			prompt: "the shared prompt",
			promptHash: "h",
		});

		expect(seen?.system).toBe("the shared prompt");
		const content = seen?.messages[0]?.content;
		expect(Array.isArray(content)).toBe(true);
		expect((content as unknown[])[1]).toMatchObject({
			type: "image",
			source: { media_type: "image/jpeg" },
		});
	});

	it("declares the env it needs so a keyless run is skipped, not silently empty", () => {
		expect(createAnthropicVisionAdapter().requiredEnv).toEqual([
			"ANTHROPIC_API_KEY",
		]);
	});

	it("throws if asked to extract from an input it does not accept", async () => {
		const adapter = createAnthropicVisionAdapter(async () => emptyMessage);
		await expect(
			adapter.extract(pdf, { model: "m", prompt: "p", promptHash: "h" }),
		).rejects.toThrow(/call accepts\(\) first/);
	});
});
