import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import type { ResponsesParseFn } from "./openai-client";
import { createPdfTextAdapter } from "./pdf-text";

const pdfWithText: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([1]),
	mime: "application/pdf",
	textLayer: "CONTINENTE\nTOTAL 1,29",
};

const pdfWithoutText: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([1]),
	mime: "application/pdf",
};

const imageInput: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1]),
	mime: "image/jpeg",
};

describe("pdf-text adapter", () => {
	it("accepts only a pdf with a probed text layer", () => {
		const adapter = createPdfTextAdapter();
		expect(adapter.accepts(pdfWithText)).toBe(true);
		expect(adapter.accepts(pdfWithoutText)).toBe(false);
		expect(adapter.accepts(imageInput)).toBe(false);
	});

	it("sends the probed text, not an image, to the injected responsesParse", async () => {
		let seenContent: unknown;
		const responsesParse: ResponsesParseFn = async (params) => {
			const [item] = params.input;
			seenContent = item && "content" in item ? item.content : undefined;
			return {
				id: "x",
				object: "response",
				created_at: 0,
				model: params.model,
				output: [],
				output_parsed: null,
			} as unknown as Awaited<ReturnType<ResponsesParseFn>>;
		};
		const adapter = createPdfTextAdapter(responsesParse);
		await adapter.extract(pdfWithText, {
			model: "m",
			prompt: "p",
			promptHash: "h",
		});

		const parts = seenContent as { type: string; text?: string }[];
		expect(parts.every((p) => p.type === "input_text")).toBe(true);
		expect(parts.some((p) => p.text?.includes("CONTINENTE"))).toBe(true);
	});

	it("throws if extract is called on a pdf with no probed text layer", async () => {
		const adapter = createPdfTextAdapter(async () => {
			throw new Error("should not be called");
		});
		await expect(
			adapter.extract(pdfWithoutText, {
				model: "m",
				prompt: "p",
				promptHash: "h",
			}),
		).rejects.toThrow(/no probed text layer/);
	});
});
