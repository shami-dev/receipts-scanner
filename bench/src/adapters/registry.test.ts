import { describe, expect, it } from "vitest";
import { ADAPTER_IDS, getAdapter } from "./registry";

describe("registry", () => {
	it("looks up openai-vision and pdf-text by id", () => {
		expect(getAdapter("openai-vision")?.id).toBe("openai-vision");
		expect(getAdapter("pdf-text")?.id).toBe("pdf-text");
	});

	it("returns undefined for an unknown adapter id", () => {
		expect(getAdapter("azure-doc-intelligence")).toBeUndefined();
	});

	it("lists every registered adapter's id", () => {
		expect(ADAPTER_IDS).toEqual(["openai-vision", "pdf-text"]);
	});
});
