import { describe, expect, it } from "vitest";
import {
	aggregate,
	metricsFor,
	oracleAgreementFor,
	percentile,
} from "./aggregate";
import { discountedReceipt, goldEntry, simpleReceipt } from "./fixtures";
import { dropLine, splitLine } from "./mutate";
import { type Prediction, type ReceiptScore, scoreReceipt } from "./receipt";

const GROSS = { discountConvention: "gross-and-discount" } as const;

function scored(
	id: string,
	strata: string[],
	prediction: Prediction,
): ReceiptScore {
	return scoreReceipt(
		goldEntry(id, simpleReceipt(), strata),
		prediction,
		GROSS,
	);
}

describe("percentile", () => {
	it("uses nearest rank, so every value reported is a value observed", () => {
		expect(percentile([10, 20, 30, 40], 50)).toBe(20);
		expect(percentile([10, 20, 30, 40], 95)).toBe(40);
		expect(percentile([7], 50)).toBe(7);
		expect(percentile([], 50)).toBeNull();
	});
});

describe("metricsFor", () => {
	it("micro-averages line rates across receipts", () => {
		const clean = scored("a", ["photo"], { receipt: simpleReceipt() });
		const dropped = scored("b", ["photo"], {
			receipt: dropLine(simpleReceipt(), 0),
		});
		const metrics = metricsFor([clean, dropped]);

		expect(metrics.receipts).toBe(2);
		expect(metrics.goldLines).toBe(6);
		expect(metrics.droppedLineRate).toBeCloseTo(1 / 6);
		expect(metrics.receiptExactRate).toBe(0.5);
	});

	it("counts a hard failure as every line lost, and reports it separately", () => {
		const failed = scored("a", ["photo"], {
			receipt: null,
			failure: { kind: "transport", message: "timeout" },
		});
		const metrics = metricsFor([failed]);
		expect(metrics.hardFailureRate).toBe(1);
		expect(metrics.droppedLineRate).toBe(1);
		expect(metrics.reconcilePassRate).toBe(0);
		expect(metrics.receiptExactRate).toBe(0);
	});

	it("averages cost per receipt and takes latency percentiles", () => {
		const a = scored("a", ["photo"], {
			receipt: simpleReceipt(),
			costUsd: 0.01,
			latencyMs: 1000,
		});
		const b = scored("b", ["photo"], {
			receipt: simpleReceipt(),
			costUsd: 0.03,
			latencyMs: 3000,
		});
		const metrics = metricsFor([a, b]);
		expect(metrics.costUsdPerReceipt).toBeCloseTo(0.02);
		expect(metrics.latencyMsP50).toBe(1000);
		expect(metrics.latencyMsP95).toBe(3000);
	});

	it("reports a field no receipt ever scored as null rather than as zero", () => {
		const clean = scored("a", ["photo"], { receipt: simpleReceipt() });
		expect(metricsFor([clean]).fieldAccuracy.ean).toBeNull();
	});
});

describe("oracleAgreementFor", () => {
	it("cross-tabs the free oracle against real correctness", () => {
		const gold = goldEntry("a", discountedReceipt(), ["photo"]);
		const exact = scoreReceipt(gold, { receipt: discountedReceipt() }, GROSS);
		// A split line balances perfectly but is not the right answer.
		const undetected = scoreReceipt(
			gold,
			{ receipt: splitLine(discountedReceipt(), 0) },
			GROSS,
		);
		// A dropped line breaks the total.
		const detected = scoreReceipt(
			gold,
			{ receipt: dropLine(discountedReceipt(), 0) },
			GROSS,
		);

		const agreement = oracleAgreementFor([exact, undetected, detected]);
		expect(agreement.reconcileOkAndExact).toBe(1);
		expect(agreement.reconcileOkAndNotExact).toBe(1);
		expect(agreement.reconcileFailAndExact).toBe(0);
		expect(agreement.reconcileFailAndNotExact).toBe(1);
		expect(agreement.flagPrecision).toBe(1);
		expect(agreement.flagRecall).toBe(0.5);
	});

	it("excludes hard failures rather than crediting the oracles for them", () => {
		const failed = scored("a", ["photo"], {
			receipt: null,
			failure: { kind: "schema", message: "did not validate" },
		});
		const agreement = oracleAgreementFor([failed]);
		expect(agreement.receipts).toBe(0);
		expect(agreement.hardFailures).toBe(1);
		expect(agreement.flagRecall).toBeNull();
	});
});

describe("aggregate", () => {
	it("reports each stratum a receipt carries, overlapping by design", () => {
		const clean = scored("a", ["photo", "short"], { receipt: simpleReceipt() });
		const dropped = scored("b", ["photo", "long"], {
			receipt: dropLine(simpleReceipt(), 0),
		});
		const summary = aggregate([clean, dropped]);

		expect(summary.byStratum.map((s) => s.stratum)).toEqual([
			"long",
			"photo",
			"short",
		]);
		const byName = Object.fromEntries(
			summary.byStratum.map((s) => [s.stratum, s.metrics]),
		);
		expect(byName.photo?.receipts).toBe(2);
		expect(byName.short?.receiptExactRate).toBe(1);
		expect(byName.long?.receiptExactRate).toBe(0);
		expect(byName.long?.droppedLineRate).toBeCloseTo(1 / 3);
		expect(summary.overall.receipts).toBe(2);
	});

	it("surfaces the union of fields no config attempted", () => {
		const netOnly = scoreReceipt(
			goldEntry("a", simpleReceipt()),
			{ receipt: simpleReceipt() },
			{ discountConvention: "net-only" },
		);
		expect(aggregate([netOnly]).notAttempted).toEqual([
			"discountCents",
			"grossPriceCents",
		]);
	});
});
