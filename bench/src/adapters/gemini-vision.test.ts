import type { GenerateContentResponse } from "@google/genai";
import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import { extractRequestText } from "../prompt";
import type { GenerateContentFn } from "./gemini-client";
import { createGeminiVisionAdapter } from "./gemini-vision";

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

const emptyResponse = {
	text: undefined,
	candidates: [{ finishReason: "STOP", content: { role: "model", parts: [] } }],
	usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
} as unknown as GenerateContentResponse;

describe("gemini-vision adapter", () => {
	it("accepts an image input and rejects a pdf input", () => {
		const adapter = createGeminiVisionAdapter();
		expect(adapter.accepts(jpeg)).toBe(true);
		expect(adapter.accepts(pdf)).toBe(false);
	});

	it("sends the image as inline data alongside the extraction instruction", async () => {
		let seen: Parameters<GenerateContentFn>[0] | undefined;
		const adapter = createGeminiVisionAdapter(async (params) => {
			seen = params;
			return emptyResponse;
		});
		await adapter.extract(jpeg, {
			model: "gemini-test",
			prompt: "p",
			promptHash: "h",
		});

		const parts = seen?.contents[0]?.parts ?? [];
		expect(parts[0]).toEqual({ text: extractRequestText() });
		expect(parts[1]).toMatchObject({
			inlineData: { mimeType: "image/jpeg" },
		});
	});

	it("declares the env it needs so a keyless run is skipped, not silently empty", () => {
		expect(createGeminiVisionAdapter().requiredEnv).toEqual(["GEMINI_API_KEY"]);
	});

	it("throws if extract is called on an input accepts() would reject", async () => {
		const adapter = createGeminiVisionAdapter(async () => {
			throw new Error("should not be called");
		});
		await expect(
			adapter.extract(pdf, { model: "m", prompt: "p", promptHash: "h" }),
		).rejects.toThrow(/cannot extract/);
	});
});
