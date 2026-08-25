import { describe, expect, it } from "vitest";
import type { InputClass } from "./input-class";
import type { PrepName } from "./prep";
import {
	ACCURACY_TIE_BAND,
	type CandidateRun,
	deriveAllClasses,
	deriveClass,
} from "./routing-derive";
import type { CanonicalReceipt } from "./schema";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import { scoreReceipt } from "./score/receipt";

const options = { discountConvention: "gross-and-discount" as const };

function target(adapter: string, model = "m", prep: PrepName = "raw") {
	return { adapter, model, prep };
}

/**
 * A prediction that drops `dropped` of the receipt's three lines, so a
 * candidate's `lineF1` is dialled directly rather than fished for.
 */
function scoreWith(
	receiptId: string,
	dropped: number,
	extras: { costUsd?: number; latencyMs?: number } = {},
) {
	const gold = goldEntry(receiptId, simpleReceipt());
	const kept = gold.truth.items.slice(0, gold.truth.items.length - dropped);
	const predicted: CanonicalReceipt = { ...gold.truth, items: kept };
	return scoreReceipt(
		gold,
		{
			receipt: predicted,
			costUsd: extras.costUsd,
			latencyMs: extras.latencyMs,
		},
		options,
	);
}

function run(
	runId: string,
	adapter: string,
	scores: ReturnType<typeof scoreWith>[],
	prep: PrepName = "raw",
): CandidateRun {
	return { runId, target: target(adapter, "m", prep), scores };
}

describe("deriveClass coverage", () => {
	it("lists a config that skipped part of the class but refuses to let it win", () => {
		const complete = run("complete", "covers-all", [
			scoreWith("r1", 1, { costUsd: 0.01 }),
			scoreWith("r2", 1, { costUsd: 0.01 }),
		]);
		// Scores only r1 — and scores it perfectly, which is exactly the
		// flattering subset the coverage rule exists to reject.
		const partial = run("partial", "skips-one", [
			scoreWith("r1", 0, { costUsd: 0.01 }),
		]);

		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[complete, partial],
		);

		expect(derived.candidates.map((c) => c.target.adapter)).toContain(
			"skips-one",
		);
		expect(
			derived.candidates.find((c) => c.target.adapter === "skips-one"),
		).toMatchObject({ covered: 1, classSize: 2, eligible: false });
		expect(derived.accuracyWinner?.target.adapter).toBe("covers-all");
		expect(derived.notes.join(" ")).toMatch(/not selectable/);
	});

	it("leaves both winners null when every candidate is partial", () => {
		const partial = run("partial", "skips-one", [scoreWith("r1", 0)]);
		const derived = deriveClass("large-photo", ["r1", "r2"], [partial]);

		expect(derived.accuracyWinner).toBeNull();
		expect(derived.valueWinner).toBeNull();
		expect(derived.notes.join(" ")).toMatch(/none is eligible/);
	});

	it("reports a class no run touched at all", () => {
		const derived = deriveClass("pdf-no-text-layer", [], []);
		expect(derived.candidates).toEqual([]);
		expect(derived.notes.join(" ")).toMatch(/falls back/);
	});

	it("counts the class from the corpus, not from the runs", () => {
		// r3 is in the class but no candidate scored it: the denominator must
		// still be 3, or a universally-skipped receipt would vanish.
		const only = run("only", "a", [scoreWith("r1", 0), scoreWith("r2", 0)]);
		const derived = deriveClass("large-photo", ["r1", "r2", "r3"], [only]);

		expect(derived.classSize).toBe(3);
		expect(derived.candidates[0]?.eligible).toBe(false);
		expect(derived.accuracyWinner).toBeNull();
	});
});

describe("deriveClass ranking", () => {
	it("ranks on lineF1, not on receiptExact", () => {
		const better = run("better", "better", [scoreWith("r1", 1)]);
		const worse = run("worse", "worse", [scoreWith("r1", 2)]);

		const derived = deriveClass("large-photo", ["r1"], [worse, better]);

		// Neither is receiptExact — a drop is never exact — so a receiptExact
		// ranking could not have separated them at all.
		expect(
			derived.candidates.every((c) => c.metrics.receiptExactRate === 0),
		).toBe(true);
		expect(derived.accuracyWinner?.target.adapter).toBe("better");
	});

	it("breaks a tie inside the band on cost, then latency", () => {
		const expensive = run("expensive", "expensive", [
			scoreWith("r1", 0, { costUsd: 0.05, latencyMs: 100 }),
		]);
		const cheap = run("cheap", "cheap", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 900 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [expensive, cheap]);
		expect(derived.accuracyWinner?.target.adapter).toBe("cheap");

		const slow = run("slow", "slow", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 900 }),
		]);
		const fast = run("fast", "fast", [
			scoreWith("r1", 0, { costUsd: 0.001, latencyMs: 10 }),
		]);
		expect(
			deriveClass("large-photo", ["r1"], [slow, fast]).accuracyWinner?.target
				.adapter,
		).toBe("fast");
	});

	it("does not let cost overturn a lead wider than the tie band", () => {
		// Three lines: dropping one costs a third of recall, far more than the
		// 2-point band, so the cheap-but-worse config must lose.
		const accurate = run("accurate", "accurate", [
			scoreWith("r1", 0, { costUsd: 0.05 }),
		]);
		const cheapWorse = run("cheap", "cheap", [
			scoreWith("r1", 1, { costUsd: 0.0001 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [accurate, cheapWorse]);
		const gap =
			(derived.candidates[0]?.metrics.lineF1 ?? 0) -
			(derived.candidates[1]?.metrics.lineF1 ?? 0);
		expect(gap).toBeGreaterThan(ACCURACY_TIE_BAND);
		expect(derived.accuracyWinner?.target.adapter).toBe("accurate");
	});

	it("is deterministic when accuracy, cost and latency all tie", () => {
		const a = run("aaa", "a", [
			scoreWith("r1", 0, { costUsd: 0.01, latencyMs: 5 }),
		]);
		const b = run("bbb", "b", [
			scoreWith("r1", 0, { costUsd: 0.01, latencyMs: 5 }),
		]);

		expect(
			deriveClass("large-photo", ["r1"], [a, b]).accuracyWinner?.runId,
		).toBe("aaa");
		expect(
			deriveClass("large-photo", ["r1"], [b, a]).accuracyWinner?.runId,
		).toBe("aaa");
	});
});

describe("deriveClass value ranking", () => {
	it("prefers a cheaper, less accurate config on lineF1 per dollar", () => {
		const accurate = run("accurate", "accurate", [
			scoreWith("r1", 0, { costUsd: 0.05 }),
		]);
		const cheap = run("cheap", "cheap", [
			scoreWith("r1", 1, { costUsd: 0.001 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [accurate, cheap]);
		expect(derived.accuracyWinner?.target.adapter).toBe("accurate");
		expect(derived.valueWinner?.target.adapter).toBe("cheap");
	});

	it("excludes a config with no recorded cost from the value ranking", () => {
		const unpriced = run("unpriced", "unpriced", [scoreWith("r1", 0)]);
		const priced = run("priced", "priced", [
			scoreWith("r1", 1, { costUsd: 0.01 }),
		]);

		const derived = deriveClass("large-photo", ["r1"], [unpriced, priced]);
		expect(derived.accuracyWinner?.target.adapter).toBe("unpriced");
		expect(derived.valueWinner?.target.adapter).toBe("priced");
		expect(derived.notes.join(" ")).toMatch(/no recorded cost/);
	});
});

describe("deriveClass winner margin", () => {
	it("pairs the winner against the runner-up and reports the interval", () => {
		const winner = run("winner", "winner", [
			scoreWith("r1", 0, { costUsd: 0.01 }),
			scoreWith("r2", 0, { costUsd: 0.01 }),
		]);
		const runnerUp = run("runner-up", "runner-up", [
			scoreWith("r1", 2, { costUsd: 0.01 }),
			scoreWith("r2", 2, { costUsd: 0.01 }),
		]);

		const derived = deriveClass(
			"large-photo",
			["r1", "r2"],
			[winner, runnerUp],
		);

		expect(derived.winnerMargin?.runnerUp.adapter).toBe("runner-up");
		expect(derived.winnerMargin?.comparison.meanDiff).toBeGreaterThan(0);
		expect(derived.winnerMargin?.comparison.n).toBe(2);
	});

	it("says so when the lead does not clear its own interval", () => {
		const a = run("a", "a", [scoreWith("r1", 0, { costUsd: 0.001 })]);
		const b = run("b", "b", [scoreWith("r1", 0, { costUsd: 0.01 })]);

		const derived = deriveClass("large-photo", ["r1"], [a, b]);
		expect(derived.winnerMargin?.comparison.meanDiff).toBe(0);
		expect(derived.notes.join(" ")).toMatch(/indistinguishable/);
	});

	it("has no margin to report against a single candidate", () => {
		const only = run("only", "only", [scoreWith("r1", 0, { costUsd: 0.01 })]);
		const derived = deriveClass("large-photo", ["r1"], [only]);

		expect(derived.winnerMargin).toBeNull();
		expect(derived.notes.join(" ")).toMatch(/unopposed/);
	});
});

describe("deriveAllClasses", () => {
	it("derives every class in the membership map, including empty ones", () => {
		const membership = new Map<InputClass, string[]>([
			["large-photo", ["r1"]],
			["small-image", []],
		]);
		const only = run("only", "only", [scoreWith("r1", 0, { costUsd: 0.01 })]);

		const derived = deriveAllClasses(membership, [only]);
		expect(derived.map((d) => d.inputClass)).toEqual([
			"large-photo",
			"small-image",
		]);
		expect(derived[1]?.accuracyWinner).toBeNull();
	});
});
