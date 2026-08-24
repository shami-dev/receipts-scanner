import { describe, expect, it } from "vitest";
import type { PreparedInput } from "../prep";
import type { ChatParseFn } from "./openai-client";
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

	it("sends the image as a data URL to the injected chatParse", async () => {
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
		const adapter = createOpenAiVisionAdapter(chatParse);
		await adapter.extract(imageInput, {
			model: "m",
			prompt: "p",
			promptHash: "h",
		});

		expect(Array.isArray(seenContent)).toBe(true);
		const parts = seenContent as {
			type: string;
			image_url?: { url: string };
		}[];
		const image = parts.find((p) => p.type === "image_url");
		expect(image?.image_url?.url).toMatch(/^data:image\/jpeg;base64,/);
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
