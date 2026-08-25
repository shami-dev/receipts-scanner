import { describe, expect, it } from "vitest";
import { syntheticLine, syntheticReceipt } from "../score/fixtures";
import {
	balancedReceipt,
	context,
	extracted,
	fakeAdapter,
	scriptAttempts,
	skipped,
} from "./fixtures";
import { runTwoModelArbitrate } from "./two-model-arbitrate";

const deps = {
	second: fakeAdapter({ id: "other-fake" }),
	secondModel: "other-model",
	template: "ARBITRATE TEMPLATE",
};

function twoLines(betaCents: number) {
	return syntheticReceipt([
		syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: betaCents }),
	]);
}

describe("runTwoModelArbitrate", () => {
	it("stops at two calls when the two configs agree", async () => {
		const script = scriptAttempts([
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		expect(script.calls.map((call) => call.adapter)).toEqual([
			"fake",
			"other-fake",
		]);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.record.fired).toBe(false);
		expect(outcome.record.disagreements).toBe(0);
		expect(outcome.result.receipt).toEqual(balancedReceipt());
	});

	it("asks the second config with its own model and the shared prompt", async () => {
		const script = scriptAttempts([
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
		]);
		await runTwoModelArbitrate(context(script.attempt), deps);

		expect(script.calls[1].model).toBe("other-model");
		expect(script.calls[1].prompt).toBe("extract this receipt");
	});

	it("pays for a third call when they disagree, and keeps the arbiter's answer", async () => {
		const arbitrated = twoLines(230);
		const script = scriptAttempts([
			extracted(twoLines(200)),
			extracted(twoLines(260)),
			extracted(arbitrated),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		expect(script.calls).toHaveLength(3);
		expect(script.calls[2].adapter).toBe("fake");
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(arbitrated);
		expect(outcome.record.fired).toBe(true);
		expect(outcome.record.changed).toBe(true);
		expect(outcome.record.disagreements).toBeGreaterThan(0);
		expect(outcome.record.calls.map((call) => call.role)).toEqual([
			"base",
			"second",
			"arbiter",
		]);
	});

	it("shows the arbiter both candidates and the template", async () => {
		const script = scriptAttempts([
			extracted(twoLines(200)),
			extracted(twoLines(260)),
			extracted(twoLines(200)),
		]);
		await runTwoModelArbitrate(context(script.attempt), deps);

		const prompt = script.calls[2].prompt ?? "";
		expect(prompt).toContain("ARBITRATE TEMPLATE");
		expect(prompt).toContain("Candidate A");
		expect(prompt).toContain("Candidate B");
		expect(prompt).toContain('"grossPriceCents": 260');
	});

	it("keeps the primary's answer when the arbitration call hard-fails", async () => {
		const primary = twoLines(200);
		const script = scriptAttempts([
			extracted(primary),
			extracted(twoLines(260)),
			extracted(null),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(primary);
		expect(outcome.record.changed).toBe(false);
		expect(outcome.record.calls).toHaveLength(3);
	});

	it("takes the second config's answer when the primary hard-failed, with no third call", async () => {
		const script = scriptAttempts([
			extracted(null),
			extracted(balancedReceipt()),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		expect(script.calls).toHaveLength(2);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(balancedReceipt());
		expect(outcome.record.changed).toBe(true);
	});

	it("falls back to the primary alone when the second config declines the input", async () => {
		const script = scriptAttempts([
			extracted(balancedReceipt()),
			skipped("image too wide"),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		expect(script.calls).toHaveLength(2);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(balancedReceipt());
		expect(outcome.record.fired).toBe(false);
		expect(outcome.record.note).toContain("image too wide");
	});

	it("skips the receipt entirely when the primary declines the input", async () => {
		const script = scriptAttempts([skipped("adapter says no")]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		expect(outcome.status).toBe("skipped");
		expect(script.calls).toHaveLength(1);
	});

	it("bills every call it made, across both models", async () => {
		const script = scriptAttempts([
			extracted(twoLines(200), {
				inputTokens: 100,
				outputTokens: 10,
				costUsd: 0.01,
			}),
			extracted(twoLines(260), {
				inputTokens: 200,
				outputTokens: 20,
				costUsd: 0.02,
			}),
			extracted(twoLines(200), {
				inputTokens: 300,
				outputTokens: 30,
				costUsd: 0.03,
			}),
		]);
		const outcome = await runTwoModelArbitrate(context(script.attempt), deps);

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.usage?.inputTokens).toBe(600);
		expect(outcome.record.calls.map((call) => call.model)).toEqual([
			"fake-model",
			"other-model",
			"fake-model",
		]);
	});
});
