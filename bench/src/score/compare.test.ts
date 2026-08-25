import { describe, expect, it } from "vitest";
import { pairedBootstrap, pairScores, receiptExactMetric } from "./compare";
import { discountedReceipt, goldEntry, simpleReceipt } from "./fixtures";
import { scoreReceipt } from "./receipt";

const options = { discountConvention: "gross-and-discount" as const };

function exactScore(id: string) {
	const gold = goldEntry(id, simpleReceipt());
	return scoreReceipt(gold, { receipt: gold.truth }, options);
}

function failedScore(id: string) {
	const gold = goldEntry(id, discountedReceipt());
	return scoreReceipt(
		gold,
		{ receipt: null, failure: { kind: "refusal", message: "no" } },
		options,
	);
}

describe("pairScores", () => {
	it("pairs only receipts scored on both sides", () => {
		const a = [exactScore("r1"), exactScore("r2")];
		const b = [exactScore("r1"), failedScore("r3")];

		const pairs = pairScores(a, b, receiptExactMetric);

		expect(pairs).toEqual([{ receiptId: "r1", a: 1, b: 1 }]);
	});

	it("defaults to the receiptExact metric", () => {
		const a = [exactScore("r1")];
		const b = [failedScore("r1")];

		expect(pairScores(a, b)).toEqual([{ receiptId: "r1", a: 1, b: 0 }]);
	});
});

describe("pairedBootstrap", () => {
	it("reports zero everything for an empty pairing", () => {
		const result = pairedBootstrap([]);
		expect(result).toMatchObject({
			n: 0,
			meanDiff: 0,
			wins: 0,
			losses: 0,
			ties: 0,
		});
	});

	it("is deterministic across two calls with the same seed", () => {
		const pairs = [
			{ receiptId: "r1", a: 1, b: 0 },
			{ receiptId: "r2", a: 0, b: 1 },
			{ receiptId: "r3", a: 1, b: 1 },
			{ receiptId: "r4", a: 0, b: 0 },
		];
		const first = pairedBootstrap(pairs, { iterations: 500 });
		const second = pairedBootstrap(pairs, { iterations: 500 });
		expect(second).toEqual(first);
	});

	it("counts wins, losses and ties from the paired diffs", () => {
		const pairs = [
			{ receiptId: "r1", a: 0, b: 1 }, // B wins
			{ receiptId: "r2", a: 1, b: 0 }, // B loses
			{ receiptId: "r3", a: 1, b: 1 }, // tie
			{ receiptId: "r4", a: 0, b: 0 }, // tie
		];
		const result = pairedBootstrap(pairs, { iterations: 200 });
		expect(result.wins).toBe(1);
		expect(result.losses).toBe(1);
		expect(result.ties).toBe(2);
		expect(result.meanA).toBe(0.5);
		expect(result.meanB).toBe(0.5);
		expect(result.meanDiff).toBe(0);
	});

	it("centers the CI near the true mean difference when B is uniformly better", () => {
		const pairs = Array.from({ length: 20 }, (_, i) => ({
			receiptId: `r${i}`,
			a: 0,
			b: 1,
		}));
		const result = pairedBootstrap(pairs, { iterations: 5000 });

		expect(result.meanDiff).toBe(1);
		expect(result.ci95[0]).toBeGreaterThan(0.5);
		expect(result.ci95[1]).toBeLessThanOrEqual(1);
	});

	it("a CI straddling zero is what an honest null result looks like", () => {
		// Alternating so the paired diff is 0 for half, +1/-1 split for the rest —
		// noisy enough that the bootstrap should not confidently exclude zero.
		const pairs = [
			{ receiptId: "r1", a: 0, b: 1 },
			{ receiptId: "r2", a: 1, b: 0 },
			{ receiptId: "r3", a: 0, b: 0 },
			{ receiptId: "r4", a: 1, b: 1 },
		];
		const result = pairedBootstrap(pairs, { iterations: 5000 });
		expect(result.ci95[0]).toBeLessThanOrEqual(0);
		expect(result.ci95[1]).toBeGreaterThanOrEqual(0);
	});
});
