import { describe, expect, it } from "vitest";
import { discountedReceipt, goldEntry, simpleReceipt } from "./fixtures";
import { dropLine, shiftPrice } from "./mutate";
import { scoreReceipt, tallyAccuracy } from "./receipt";

const GROSS = { discountConvention: "gross-and-discount" } as const;

describe("scoreReceipt", () => {
	it("scores a perfect prediction as exact", () => {
		const gold = goldEntry("synthetic-001", discountedReceipt());
		const score = scoreReceipt(gold, { receipt: discountedReceipt() }, GROSS);

		expect(score.receiptExact).toBe(true);
		expect(score.matchedLineCount).toBe(3);
		expect(score.exactLineCount).toBe(3);
		expect(score.droppedLineCount).toBe(0);
		expect(score.extraLineCount).toBe(0);
		expect(score.hardFailure).toBeNull();
		expect(score.reconcile).toEqual({ ok: true, failedOracles: [] });
	});

	it("runs the oracles on the prediction, not on gold", () => {
		const gold = goldEntry("synthetic-001", simpleReceipt());
		// Shifting a price leaves the receipt internally consistent per line but
		// breaks the receipt-wide total — exactly what oracle 1 is for.
		const score = scoreReceipt(
			gold,
			{ receipt: shiftPrice(simpleReceipt(), 0, 5) },
			GROSS,
		);
		expect(score.reconcile?.ok).toBe(false);
		expect(score.reconcile?.failedOracles).toEqual(["total"]);
	});

	it("counts field verdicts over matched lines only, so drops stay a line metric", () => {
		const gold = goldEntry("synthetic-001", simpleReceipt());
		const score = scoreReceipt(
			gold,
			{ receipt: dropLine(simpleReceipt(), 1) },
			GROSS,
		);

		expect(score.droppedLineCount).toBe(1);
		expect(score.lineFields.rawName.correct).toBe(2);
		expect(score.lineFields.rawName.wrong).toBe(0);
		expect(tallyAccuracy(score.lineFields.rawName)).toBe(1);
		expect(score.receiptExact).toBe(false);
	});

	it("treats a hard failure as a total loss rather than as missing data", () => {
		const gold = goldEntry("synthetic-001", simpleReceipt());
		const score = scoreReceipt(
			gold,
			{ receipt: null, failure: { kind: "refusal", message: "declined" } },
			GROSS,
		);

		expect(score.hardFailure).toBe("refusal");
		expect(score.droppedLineCount).toBe(3);
		expect(score.matchedLineCount).toBe(0);
		expect(score.receiptExact).toBe(false);
		expect(score.receiptFields.totalPaidCents).toBe("missing");
		// No prediction means there is nothing for the oracles to check — which
		// is not the same as the oracles failing.
		expect(score.reconcile).toBeNull();
	});

	it("carries cost, latency and the not-attempted set through to the report", () => {
		const gold = goldEntry("synthetic-001", simpleReceipt());
		const score = scoreReceipt(
			gold,
			{ receipt: simpleReceipt(), costUsd: 0.0123, latencyMs: 4200 },
			{ discountConvention: "net-only", notAttempted: ["storeSection"] },
		);
		expect(score.costUsd).toBe(0.0123);
		expect(score.latencyMs).toBe(4200);
		expect(score.notAttempted).toEqual([
			"discountCents",
			"grossPriceCents",
			"storeSection",
		]);
	});

	it("does not let a wrong receipt total pass as exact", () => {
		const gold = goldEntry("synthetic-001", simpleReceipt());
		const predicted = { ...simpleReceipt(), totalPaidCents: 601 };
		const score = scoreReceipt(gold, { receipt: predicted }, GROSS);
		expect(score.receiptFields.totalPaidCents).toBe("wrong");
		expect(score.receiptExact).toBe(false);
	});
});
