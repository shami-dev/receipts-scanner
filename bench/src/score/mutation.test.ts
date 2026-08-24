/**
 * Mutation validation: the scorer is proved correct with zero API spend.
 *
 * Gold scored against itself must be an exact 100% on every metric. Gold
 * scored against a *deliberately* corrupted copy must move the specific
 * metric that corruption targets, by the specific amount — a scorer that
 * quietly forgives a dropped line, or that reports a reordered receipt as
 * wrong, fails here long before it can produce a confident wrong number from
 * a real model.
 *
 * Two of these cases are findings in their own right, not just assertions:
 * a split line keeps every sum intact, so the reconciliation oracles pass a
 * receipt that is wrong; and a net-only extraction cannot satisfy the
 * savings oracle at all.
 */

import { describe, expect, it } from "vitest";
import type { CanonicalReceipt } from "../schema";
import { metricsFor, oracleAgreementFor } from "./aggregate";
import type { CompareOptions } from "./fields";
import {
	discountedReceipt,
	duplicateLinesReceipt,
	goldEntry,
	simpleReceipt,
} from "./fixtures";
import {
	dropLine,
	shiftPrice,
	splitLine,
	swapLines,
	toNetOnly,
	truncateName,
} from "./mutate";
import { type Prediction, type ReceiptScore, scoreReceipt } from "./receipt";

const GROSS: CompareOptions = { discountConvention: "gross-and-discount" };
const NET: CompareOptions = { discountConvention: "net-only" };

function score(
	gold: CanonicalReceipt,
	predicted: CanonicalReceipt | Prediction,
	options: CompareOptions = GROSS,
): ReceiptScore {
	const prediction: Prediction =
		"receipt" in predicted ? predicted : { receipt: predicted };
	return scoreReceipt(goldEntry("synthetic-001", gold), prediction, options);
}

describe("gold against itself", () => {
	const fixtures = {
		simple: simpleReceipt,
		discounted: discountedReceipt,
		"indistinct duplicates": duplicateLinesReceipt,
	};

	for (const [name, build] of Object.entries(fixtures)) {
		it(`is a perfect 100% on ${name}`, () => {
			const result = score(build(), build());
			const metrics = metricsFor([result]);

			expect(result.receiptExact).toBe(true);
			expect(metrics.receiptExactRate).toBe(1);
			expect(metrics.lineF1).toBe(1);
			expect(metrics.lineExactRate).toBe(1);
			expect(metrics.droppedLineRate).toBe(0);
			expect(metrics.extraLineRate).toBe(0);
			expect(metrics.reconcilePassRate).toBe(1);
			expect(metrics.hardFailureRate).toBe(0);
			expect(metrics.totalPaidExactRate).toBe(1);
			expect(metrics.dateExactRate).toBe(1);
			expect(metrics.storeMatchRate).toBe(1);
			for (const [field, accuracy] of Object.entries(metrics.fieldAccuracy)) {
				expect([1, null], `${field} on ${name}`).toContain(accuracy);
			}
		});
	}
});

describe("a dropped line", () => {
	const result = score(discountedReceipt(), dropLine(discountedReceipt(), 1));
	const metrics = metricsFor([result]);

	it("is counted as dropped, not as a wrong field", () => {
		expect(result.droppedLineCount).toBe(1);
		expect(result.extraLineCount).toBe(0);
		expect(metrics.droppedLineRate).toBeCloseTo(1 / 3);
		expect(metrics.lineRecall).toBeCloseTo(2 / 3);
		expect(metrics.linePrecision).toBe(1);
		expect(metrics.lineF1).toBeCloseTo(0.8);
		expect(metrics.lineExactRate).toBeCloseTo(2 / 3);
	});

	it("costs the receipt its exact score and is caught by the total oracle", () => {
		expect(result.receiptExact).toBe(false);
		expect(result.reconcile?.ok).toBe(false);
		expect(result.reconcile?.failedOracles).toEqual(["total"]);
	});
});

describe("a split line", () => {
	const result = score(discountedReceipt(), splitLine(discountedReceipt(), 0));
	const metrics = metricsFor([result]);

	it("is counted as an extra prediction, with every gold line still found", () => {
		expect(result.matchedLineCount).toBe(3);
		expect(result.droppedLineCount).toBe(0);
		expect(result.extraLineCount).toBe(1);
		expect(metrics.lineRecall).toBe(1);
		expect(metrics.linePrecision).toBe(0.75);
	});

	it("puts the split line's money fields wrong", () => {
		expect(metrics.fieldAccuracy.netTotalCents).toBeCloseTo(2 / 3);
		expect(metrics.fieldAccuracy.grossPriceCents).toBeCloseTo(2 / 3);
		expect(result.receiptExact).toBe(false);
	});

	it("passes every oracle regardless — the blind spot the labelled corpus exists to measure", () => {
		expect(result.reconcile?.ok).toBe(true);
		expect(oracleAgreementFor([result]).reconcileOkAndNotExact).toBe(1);
	});
});

describe("reordered lines", () => {
	it("change nothing: alignment is order-free", () => {
		const result = score(
			discountedReceipt(),
			swapLines(discountedReceipt(), 0, 2),
		);
		const metrics = metricsFor([result]);
		expect(result.receiptExact).toBe(true);
		expect(metrics.lineF1).toBe(1);
		expect(metrics.lineExactRate).toBe(1);
	});

	it("still pair by price when two lines are indistinct by name", () => {
		const result = score(
			duplicateLinesReceipt(),
			swapLines(duplicateLinesReceipt(), 0, 1),
		);
		expect(result.receiptExact).toBe(true);
		expect(metricsFor([result]).fieldAccuracy.netTotalCents).toBe(1);
	});
});

describe("a one-cent price shift", () => {
	const result = score(simpleReceipt(), shiftPrice(simpleReceipt(), 0, 1));
	const metrics = metricsFor([result]);

	it("keeps the line matched and fails only its money fields", () => {
		expect(result.matchedLineCount).toBe(3);
		expect(result.droppedLineCount).toBe(0);
		expect(metrics.fieldAccuracy.netTotalCents).toBeCloseTo(2 / 3);
		expect(metrics.fieldAccuracy.rawName).toBe(1);
		expect(metrics.lineExactRate).toBeCloseTo(2 / 3);
		expect(result.receiptExact).toBe(false);
	});

	it("is caught by the total oracle, one cent being enough", () => {
		expect(result.reconcile?.failedOracles).toEqual(["total"]);
	});
});

describe("a truncated name", () => {
	it("is correct when the receipt's own rendering clipped it", () => {
		// "PRODUTO ALFA GRANDE" (19 chars) clipped to 17 — the corpus's
		// render-truncation case, where both readings are right.
		const result = score(
			discountedReceipt(),
			truncateName(discountedReceipt(), 0, 17),
		);
		expect(result.receiptExact).toBe(true);
		expect(metricsFor([result]).fieldAccuracy.rawName).toBe(1);
	});

	it("is wrong, but still the same line, when most of the name is gone", () => {
		const result = score(
			discountedReceipt(),
			truncateName(discountedReceipt(), 0, 6),
		);
		expect(result.matchedLineCount).toBe(3);
		expect(metricsFor([result]).fieldAccuracy.rawName).toBeCloseTo(2 / 3);
		expect(result.receiptExact).toBe(false);
	});

	it("stops being the same line at all once nothing identifying is left", () => {
		const result = score(
			discountedReceipt(),
			truncateName(discountedReceipt(), 0, 3),
		);
		expect(result.droppedLineCount).toBe(1);
		expect(result.extraLineCount).toBe(1);
	});
});

describe("a net-only extraction", () => {
	const netOnly = toNetOnly(discountedReceipt());

	it("is perfect under its own convention, over a smaller field set", () => {
		const result = score(discountedReceipt(), netOnly, NET);
		const metrics = metricsFor([result]);
		expect(result.receiptExact).toBe(true);
		expect(metrics.lineExactRate).toBe(1);
		expect(metrics.fieldAccuracy.grossPriceCents).toBeNull();
		expect(metrics.fieldAccuracy.discountCents).toBeNull();
		expect(result.notAttempted).toEqual(["discountCents", "grossPriceCents"]);
	});

	it("is wrong when scored as though it reported gross and discount", () => {
		const result = score(discountedReceipt(), netOnly, GROSS);
		expect(result.receiptExact).toBe(false);
		expect(metricsFor([result]).fieldAccuracy.grossPriceCents).toBeCloseTo(
			2 / 3,
		);
	});

	it("cannot satisfy the savings oracle, which needs line discounts", () => {
		const result = score(discountedReceipt(), netOnly, NET);
		expect(result.reconcile?.failedOracles).toEqual(["savings"]);
	});
});
