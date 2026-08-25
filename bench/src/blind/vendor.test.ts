import { describe, expect, it } from "vitest";
import { vendorFor } from "./vendor";

describe("vendorFor", () => {
	it("infers the vendor from the model id when none is given", () => {
		expect(vendorFor("claude-opus-4-5-20251101")).toBe("anthropic");
		expect(vendorFor("gpt-5.5-2026-04-23")).toBe("openai");
	});

	it("lets an explicit --vendor win over the inference", () => {
		expect(vendorFor("some-proxy-model", "anthropic")).toBe("anthropic");
	});

	it("rejects a vendor it does not have an adapter for", () => {
		expect(() => vendorFor("gemini-2-2026-01-01", "google")).toThrow(
			/--vendor must be/,
		);
	});
});
