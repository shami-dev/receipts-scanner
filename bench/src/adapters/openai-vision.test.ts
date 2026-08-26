import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import type { ResponsesParseFn } from "./openai-client";
import { createOpenAiVisionAdapter } from "./openai-vision";

const imageInput: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1, 2, 3]),
	mime: "image/jpeg",
};

const pdfInput: PreparedInput = {
	kind: "pdf",
	bytes: new Uint8Array([1]),
	mime: "application/pdf",
	textLayer: "CONTINENTE\nTOTAL 1,29",
};

describe("openai-vision adapter", () => {
	it("accepts an image input and rejects a pdf input", () => {
		const adapter = createOpenAiVisionAdapter();
		expect(adapter.accepts(imageInput)).toBe(true);
		expect(adapter.accepts(pdfInput)).toBe(false);
	});

	it("sends the image as a data URL to the injected responsesParse", async () => {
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
		const adapter = createOpenAiVisionAdapter(responsesParse);
		await adapter.extract(imageInput, {
			model: "m",
			prompt: "p",
			promptHash: "h",
		});

		expect(Array.isArray(seenContent)).toBe(true);
		const parts = seenContent as {
			type: string;
			image_url?: string;
		}[];
		const image = parts.find((p) => p.type === "input_image");
		expect(image?.image_url).toMatch(/^data:image\/jpeg;base64,/);
	});

	it("passes reasoningEffort and verbosity from the config to callExtraction", async () => {
		let seenParams: Parameters<ResponsesParseFn>[0] | undefined;
		const responsesParse: ResponsesParseFn = async (params) => {
			seenParams = params;
			return {
				id: "x",
				object: "response",
				created_at: 0,
				model: params.model,
				output: [],
				output_parsed: null,
			} as unknown as Awaited<ReturnType<ResponsesParseFn>>;
		};
		const adapter = createOpenAiVisionAdapter(responsesParse);
		await adapter.extract(imageInput, {
			model: "gpt-5.6-luna",
			prompt: "p",
			promptHash: "h",
			reasoningEffort: "low",
			verbosity: "medium",
		});

		expect(seenParams?.reasoningEffort).toBe("low");
		expect(seenParams?.verbosity).toBe("medium");
	});

	it("throws if extract is called on an input accepts() would reject", async () => {
		const adapter = createOpenAiVisionAdapter(async () => {
			throw new Error("should not be called");
		});
		await expect(
			adapter.extract(pdfInput, { model: "m", prompt: "p", promptHash: "h" }),
		).rejects.toThrow(/cannot extract/);
	});
});
