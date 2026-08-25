import { describe, expect, it } from "vitest";
import { syntheticLine, syntheticReceipt } from "../score/fixtures";
import {
	ARBITRATE_PROMPT_FILE,
	composeArbitrationPrompt,
	composeRepairPrompt,
	loadStrategyTemplate,
	REPAIR_PROMPT_FILE,
} from "./prompts";

const base = "BASE PROMPT";
const receipt = syntheticReceipt([
	syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
]);

describe("composeRepairPrompt", () => {
	it("keeps the extraction rules, adds the template, the previous answer and the failing checks", () => {
		const prompt = composeRepairPrompt(base, "TEMPLATE", receipt, [
			{ oracle: "total", message: "lines sum to 100, total says 300" },
		]);

		expect(prompt.startsWith(base)).toBe(true);
		expect(prompt).toContain("TEMPLATE");
		expect(prompt).toContain("## Your previous answer");
		expect(prompt).toContain('"rawName": "PRODUTO ALFA"');
		expect(prompt).toContain("`total`: lines sum to 100, total says 300");
	});
});

describe("composeArbitrationPrompt", () => {
	it("labels the two candidates so the arbiter can tell them apart", () => {
		const other = syntheticReceipt([
			syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
		]);
		const prompt = composeArbitrationPrompt(base, "TEMPLATE", receipt, other);

		expect(prompt).toContain("## Candidate A");
		expect(prompt).toContain("## Candidate B");
		expect(prompt.indexOf("PRODUTO ALFA")).toBeLessThan(
			prompt.indexOf("PRODUTO BETA"),
		);
	});
});

describe("the committed templates", () => {
	// These two files are the experimental variable for a strategy run — the
	// manifest records their hash — so a run must not be able to start with one
	// missing or renamed.
	it("load from bench/prompts", () => {
		expect(loadStrategyTemplate(REPAIR_PROMPT_FILE).length).toBeGreaterThan(0);
		expect(loadStrategyTemplate(ARBITRATE_PROMPT_FILE).length).toBeGreaterThan(
			0,
		);
	});

	it("tell the model not to invent a line to satisfy a check", () => {
		expect(loadStrategyTemplate(REPAIR_PROMPT_FILE)).toContain(
			"Never add a line",
		);
	});
});
