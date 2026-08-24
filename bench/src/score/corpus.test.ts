/**
 * The mutation suite, run against the *real* corpus rather than synthetic
 * fixtures. bench/corpus/ is gitignored, so this whole file skips in CI —
 * which is exactly why the synthetic suites next to it exist. Locally it is
 * the strongest check available: 39 hand-verified receipts, each of which
 * must score a perfect 100% against itself and must visibly break under a
 * dropped line.
 */

import { describe, expect, it } from "vitest";
import { loadCorpus } from "../corpus";
import { aggregate } from "./aggregate";
import type { CompareOptions } from "./fields";
import { dropLine, swapLines } from "./mutate";
import { type GoldEntry, scoreReceipt } from "./receipt";
import {
	collectForbiddenStrings,
	findCorpusLeaks,
	renderReport,
} from "./report";

const GROSS: CompareOptions = { discountConvention: "gross-and-discount" };

const golds: GoldEntry[] = loadCorpus().entries.map(({ gold }) => ({
	id: gold.id,
	strata: gold.strata,
	truth: gold.truth,
}));

describe.skipIf(golds.length === 0)("the real corpus", () => {
	it("scores every gold receipt against itself as exact", () => {
		const scores = golds.map((gold) =>
			scoreReceipt(gold, { receipt: gold.truth }, GROSS),
		);
		const notExact = scores
			.filter((s) => !s.receiptExact)
			.map((s) => s.receiptId);
		expect(notExact).toEqual([]);

		const summary = aggregate(scores);
		expect(summary.overall.receiptExactRate).toBe(1);
		expect(summary.overall.lineF1).toBe(1);
		expect(summary.overall.droppedLineRate).toBe(0);
		expect(summary.overall.reconcilePassRate).toBe(1);
	});

	it("is unaffected by line order on every receipt with more than one line", () => {
		for (const gold of golds) {
			if (gold.truth.items.length < 2) continue;
			const reordered = swapLines(gold.truth, 0, gold.truth.items.length - 1);
			const score = scoreReceipt(gold, { receipt: reordered }, GROSS);
			expect(score.receiptExact, gold.id).toBe(true);
		}
	});

	it("counts exactly one dropped line when one line is omitted", () => {
		for (const gold of golds) {
			if (gold.truth.items.length < 2) continue;
			const score = scoreReceipt(
				gold,
				{ receipt: dropLine(gold.truth, 0) },
				GROSS,
			);
			expect(score.droppedLineCount, gold.id).toBe(1);
			expect(score.extraLineCount, gold.id).toBe(0);
			expect(score.receiptExact, gold.id).toBe(false);
		}
	});

	it("renders a whole-corpus report with no corpus string in it", () => {
		const scores = golds.map((gold) =>
			scoreReceipt(gold, { receipt: gold.truth }, GROSS),
		);
		const markdown = renderReport(scores, aggregate(scores), {
			configId: "identity",
			split: "dev",
		});
		expect(findCorpusLeaks(markdown, collectForbiddenStrings(golds))).toEqual(
			[],
		);
	});
});
