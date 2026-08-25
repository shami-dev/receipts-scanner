import { describe, expect, it } from "vitest";
import { ADAPTER_IDS, getAdapter } from "./registry";

describe("registry", () => {
	it("looks up every registered adapter by id", () => {
		expect(getAdapter("openai-vision")?.id).toBe("openai-vision");
		expect(getAdapter("pdf-text")?.id).toBe("pdf-text");
		expect(getAdapter("anthropic-vision")?.id).toBe("anthropic-vision");
		expect(getAdapter("gemini-vision")?.id).toBe("gemini-vision");
		expect(getAdapter("azure-doc-intelligence")?.id).toBe(
			"azure-doc-intelligence",
		);
		expect(getAdapter("aws-textract")?.id).toBe("aws-textract");
		expect(getAdapter("local-ocr")?.id).toBe("local-ocr");
	});

	it("returns undefined for an unknown adapter id", () => {
		expect(getAdapter("does-not-exist")).toBeUndefined();
	});

	it("lists every registered adapter's id", () => {
		expect(ADAPTER_IDS).toEqual([
			"openai-vision",
			"pdf-text",
			"anthropic-vision",
			"gemini-vision",
			"azure-doc-intelligence",
			"aws-textract",
			"local-ocr",
		]);
	});

	it("gives the doc parsers the seam's promptless, net-only shape", () => {
		for (const id of ["azure-doc-intelligence", "aws-textract"]) {
			const adapter = getAdapter(id);
			expect(adapter?.usesPrompt).toBe(false);
			expect(adapter?.discountConvention).toBe("net-only");
			expect(adapter?.notAttemptedFields).toContain("taxClass");
		}
	});

	it("leaves the prompt-driven adapters prompt-driven", () => {
		for (const id of [
			"openai-vision",
			"pdf-text",
			"anthropic-vision",
			"gemini-vision",
			"local-ocr",
		]) {
			// Unset rather than `true` — the default is "this adapter uses a prompt".
			expect(getAdapter(id)?.usesPrompt).toBeUndefined();
		}
	});
});
