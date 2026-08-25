import { describe, expect, it } from "vitest";
import { reconcileCanonicalReceipt } from "../reconcile";
import {
	balancedReceipt,
	context,
	doublyUnbalancedReceipt,
	extracted,
	scriptAttempts,
	skipped,
	unbalancedReceipt,
} from "./fixtures";
import { runReconcileRepair } from "./reconcile-repair";

const template = "REPAIR TEMPLATE";

describe("the fixtures this suite reasons about", () => {
	it("has a balanced receipt that passes every oracle and unbalanced ones that do not", () => {
		expect(reconcileCanonicalReceipt(balancedReceipt()).ok).toBe(true);
		expect(
			reconcileCanonicalReceipt(unbalancedReceipt()).failures,
		).toHaveLength(1);
		expect(
			reconcileCanonicalReceipt(doublyUnbalancedReceipt()).failures.length,
		).toBeGreaterThan(1);
	});
});

describe("runReconcileRepair", () => {
	it("does not pay for a repair when the first answer reconciles", async () => {
		const script = scriptAttempts([extracted(balancedReceipt())]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		expect(script.calls).toHaveLength(1);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.record.fired).toBe(false);
		expect(outcome.record.reconcileFailures).toEqual({ before: 0, after: 0 });
	});

	it("repairs a failing receipt and keeps the repaired answer", async () => {
		const repaired = balancedReceipt();
		const script = scriptAttempts([
			extracted(unbalancedReceipt()),
			extracted(repaired),
		]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		expect(script.calls).toHaveLength(2);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(repaired);
		expect(outcome.record.fired).toBe(true);
		expect(outcome.record.changed).toBe(true);
		expect(outcome.record.reconcileFailures).toEqual({ before: 1, after: 0 });
	});

	it("sends the repair round the template, the previous answer and the failing check", async () => {
		const previous = unbalancedReceipt();
		const script = scriptAttempts([
			extracted(previous),
			extracted(balancedReceipt()),
		]);
		await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 1 },
			template,
		);

		const repairPrompt = script.calls[1].prompt ?? "";
		expect(repairPrompt).toContain(template);
		expect(repairPrompt).toContain("extract this receipt");
		expect(repairPrompt).toContain(previous.items[0].rawName);
		expect(repairPrompt).toContain("`total`");
	});

	it("rejects a repair that does not reduce the failure count, and stops asking", async () => {
		const base = unbalancedReceipt();
		const script = scriptAttempts([
			extracted(base),
			extracted(doublyUnbalancedReceipt()),
		]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		// Two calls, not three: a rejected round ends the loop.
		expect(script.calls).toHaveLength(2);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(base);
		expect(outcome.record.fired).toBe(true);
		expect(outcome.record.changed).toBe(false);
		expect(outcome.record.reconcileFailures).toEqual({ before: 1, after: 1 });
	});

	it("bills the rejected round anyway", async () => {
		const script = scriptAttempts([
			extracted(unbalancedReceipt(), {
				inputTokens: 100,
				outputTokens: 10,
				costUsd: 0.01,
			}),
			extracted(doublyUnbalancedReceipt(), {
				inputTokens: 200,
				outputTokens: 20,
				costUsd: 0.02,
			}),
		]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.usage).toMatchObject({
			inputTokens: 300,
			outputTokens: 30,
			costUsd: 0.03,
		});
		expect(outcome.record.calls.map((call) => call.role)).toEqual([
			"base",
			"repair",
		]);
	});

	it("stops at maxRounds even when the receipt still does not reconcile", async () => {
		const script = scriptAttempts([
			extracted(doublyUnbalancedReceipt()),
			extracted(unbalancedReceipt()),
			extracted(unbalancedReceipt()),
		]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 1 },
			template,
		);

		expect(script.calls).toHaveLength(2);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.record.reconcileFailures?.after).toBe(1);
	});

	it("attempts no repair when the base call hard-failed", async () => {
		const script = scriptAttempts([extracted(null)]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		expect(script.calls).toHaveLength(1);
		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toBeNull();
		expect(outcome.record.fired).toBe(false);
		expect(outcome.record.note).toContain("no JSON");
	});

	it("keeps the base answer when a repair round itself hard-fails", async () => {
		const base = unbalancedReceipt();
		const script = scriptAttempts([extracted(base), extracted(null)]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		if (outcome.status !== "extracted") throw new Error("expected extraction");
		expect(outcome.result.receipt).toEqual(base);
		expect(outcome.record.changed).toBe(false);
		expect(outcome.record.calls).toHaveLength(2);
	});

	it("passes a skipped input straight through", async () => {
		const script = scriptAttempts([skipped("adapter says no")]);
		const outcome = await runReconcileRepair(
			context(script.attempt),
			{ maxRounds: 2 },
			template,
		);

		expect(outcome.status).toBe("skipped");
		expect(script.calls).toHaveLength(1);
	});
});
