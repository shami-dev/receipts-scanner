import { describe, expect, it } from "vitest";
import { requirePrompt } from "./types";

describe("requirePrompt", () => {
	it("returns the prompt a prompt-driven adapter was given", () => {
		expect(
			requirePrompt(
				{ model: "m", prompt: "extract this", promptHash: "h" },
				"openai-vision",
			),
		).toBe("extract this");
	});

	it("names the adapter when a promptless config reaches one that needs a prompt", () => {
		expect(() =>
			requirePrompt(
				{ model: "m", prompt: null, promptHash: null },
				"openai-vision",
			),
		).toThrow(/openai-vision: run config carries no prompt/);
	});
});
