import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import { createLocalOcrAdapter } from "./local-ocr";
import type { ChatParseFn } from "./openai-client";
import type { TesseractRunner } from "./tesseract";

const imageInput: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1]),
	mime: "image/jpeg",
};

const pdfInput: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([1]),
	mime: "application/pdf",
};

const fakeRunTesseract: TesseractRunner = (args) => {
	const outBase = args[1];
	if (outBase === undefined) throw new Error("no output base arg");
	writeFileSync(`${outBase}.txt`, "CONTINENTE\nTOTAL 1,29");
};

describe("local-ocr adapter", () => {
	it("accepts only images", () => {
		const adapter = createLocalOcrAdapter(undefined, fakeRunTesseract);
		expect(adapter.accepts(imageInput)).toBe(true);
		expect(adapter.accepts(pdfInput)).toBe(false);
	});

	it("sends the OCR'd text, not the image bytes, to the injected chatParse", async () => {
		let seenContent: unknown;
		const chatParse: ChatParseFn = async (params) => {
			seenContent = params.messages[1]?.content;
			return {
				id: "x",
				object: "chat.completion",
				created: 0,
				model: params.model,
				choices: [],
			} as Awaited<ReturnType<ChatParseFn>>;
		};
		const adapter = createLocalOcrAdapter(chatParse, fakeRunTesseract);
		await adapter.extract(imageInput, {
			model: "m",
			prompt: "p",
			promptHash: "h",
		});

		const parts = seenContent as { type: string; text?: string }[];
		expect(parts.every((p) => p.type === "text")).toBe(true);
		expect(parts.some((p) => p.text?.includes("CONTINENTE"))).toBe(true);
	});

	it("throws if extract is called on a non-image input", async () => {
		const adapter = createLocalOcrAdapter(async () => {
			throw new Error("should not be called");
		}, fakeRunTesseract);
		await expect(
			adapter.extract(pdfInput, { model: "m", prompt: "p", promptHash: "h" }),
		).rejects.toThrow(/call accepts\(\) first/);
	});
});
