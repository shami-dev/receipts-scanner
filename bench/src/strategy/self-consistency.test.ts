import { describe, expect, it } from "vitest";
import { syntheticLine, syntheticReceipt } from "../score/fixtures";
import {
	balancedReceipt,
	context,
	extracted,
	scriptAttempts,
	skipped,
} from "./fixtures";
import { runSelfConsistency } from "./self-consistency";

function twoLines(betaCents: number) {
	return syntheticReceipt([
		syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: betaCents }),
	]);
}

describe("runSelfConsistency", () => {
	it("makes exactly k calls and records them", async () => {
		const script = scriptAttempts([
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		expect(script.calls).toHaveLength(3);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.record.calls.map((call) => call.role)).toEqual([
			"base",
			"vote",
			"vote",
		]);
		expect(outcome.record.votes).toEqual({
			candidates: 3,
			lines: 2,
			unanimousLines: 2,
		});
	});

	it("reports an unchanged answer when every call agreed", async () => {
		const script = scriptAttempts([
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.record.changed).toBe(false);
		expect(outcome.result.receipt).toEqual(balancedReceipt());
	});

	it("overrules the first call when the other two agree against it", async () => {
		const script = scriptAttempts([
			extracted(twoLines(260)),
			extracted(twoLines(200)),
			extracted(twoLines(200)),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt?.items[1].grossPriceCents).toBe(200);
		expect(outcome.record.changed).toBe(true);
		expect(outcome.record.votes?.unanimousLines).toBe(1);
	});

	it("sums the cost of every call, including the ones that lost the vote", async () => {
		const usage = { inputTokens: 100, outputTokens: 10, costUsd: 0.01 };
		const script = scriptAttempts([
			extracted(balancedReceipt(), usage),
			extracted(balancedReceipt(), usage),
			extracted(balancedReceipt(), usage),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.usage?.inputTokens).toBe(300);
		expect(outcome.result.usage?.costUsd).toBeCloseTo(0.03, 10);
		expect(outcome.result.latencyMs).toBe(30);
	});

	it("votes among the survivors when a call hard-fails, and says how many voted", async () => {
		const script = scriptAttempts([
			extracted(null),
			extracted(balancedReceipt()),
			extracted(balancedReceipt()),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(balancedReceipt());
		expect(outcome.result.failure).toBeUndefined();
		expect(outcome.record.votes?.candidates).toBe(2);
		expect(outcome.record.note).toContain("2/3");
	});

	it("keeps the first call's hard failure when every call failed", async () => {
		const script = scriptAttempts([
			extracted(null),
			extracted(null),
			extracted(null),
		]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toBeNull();
		expect(outcome.result.failure?.kind).toBe("schema");
		expect(outcome.record.calls).toHaveLength(3);
	});

	it("skips without paying for the remaining calls when the input is not accepted", async () => {
		const script = scriptAttempts([skipped("adapter says no")]);
		const outcome = await runSelfConsistency(context(script.attempt), { k: 3 });

		expect(outcome.status).toBe("skipped");
		expect(script.calls).toHaveLength(1);
	});
});
