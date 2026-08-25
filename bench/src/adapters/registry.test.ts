import { describe, expect, it } from "vitest";
import { ADAPTER_IDS, getAdapter } from "./registry";

describe("registry", () => {
	it("looks up every registered adapter by id", () => {
		expect(getAdapter("openai-vision")?.id).toBe("openai-vision");
		expect(getAdapter("pdf-text")?.id).toBe("pdf-text");
		expect(getAdapter("anthropic-vision")?.id).toBe("anthropic-vision");
		expect(getAdapter("gemini-vision")?.id).toBe("gemini-vision");
	});

	it("returns undefined for an unknown adapter id", () => {
		expect(getAdapter("azure-doc-intelligence")).toBeUndefined();
	});

	it("lists every registered adapter's id", () => {
		expect(ADAPTER_IDS).toEqual([
			"openai-vision",
			"pdf-text",
			"anthropic-vision",
			"gemini-vision",
		]);
	});
});
