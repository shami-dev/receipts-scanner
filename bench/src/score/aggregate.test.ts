import { describe, expect, it } from "vitest";
import {
	aggregate,
	type Metrics,
	meanMetrics,
	metricsFor,
	oracleAgreementFor,
	percentile,
	summarizeRepeats,
} from "./aggregate";
import { LINE_FIELDS, RECEIPT_FIELDS, type ScoredField } from "./fields";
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

describe("summarizeRepeats", () => {
	const m = (over: Partial<Metrics>): Metrics =>
		({
			receipts: 12,
			goldLines: 100,
			predictedLines: 100,
			hardFailureRate: 0,
			receiptExactRate: 0,
			lineRecall: null,
			linePrecision: null,
			lineF1: null,
			droppedLineRate: null,
			extraLineRate: null,
			lineExactRate: null,
			totalPaidExactRate: null,
			dateExactRate: null,
			storeMatchRate: null,
			fieldAccuracy: {} as Metrics["fieldAccuracy"],
			reconcilePassRate: 0,
			costUsdPerReceipt: null,
			latencyMsP50: null,
			latencyMsP95: null,
			...over,
		}) as Metrics;

	it("takes the unweighted mean and the max-minus-min range across repeats", () => {
		const summary = summarizeRepeats([
			m({ lineF1: 0.73 }),
			m({ lineF1: 0.728 }),
			m({ lineF1: 0.699 }),
		]);
		expect(summary.n).toBe(3);
		const f1 = summary.byMetric.lineF1;
		expect(f1.mean).toBeCloseTo((0.73 + 0.728 + 0.699) / 3);
		expect(f1.min).toBeCloseTo(0.699);
		expect(f1.max).toBeCloseTo(0.73);
		expect(f1.spread).toBeCloseTo(0.031);
	});

	it("reports spread 0 and n 1 for a single repeat", () => {
		const f1 = summarizeRepeats([m({ lineF1: 0.9 })]).byMetric.lineF1;
		expect(f1).toEqual({ n: 1, mean: 0.9, min: 0.9, max: 0.9, spread: 0 });
	});

	it("leaves a metric no repeat produced as null, not zero", () => {
		const dropped = summarizeRepeats([m({}), m({})]).byMetric.droppedLineRate;
		expect(dropped).toEqual({
			n: 2,
			mean: null,
			min: null,
			max: null,
			spread: null,
		});
	});
});

const emptyFieldAccuracy = Object.fromEntries(
	[...LINE_FIELDS, ...RECEIPT_FIELDS].map((field) => [field, null]),
) as Record<ScoredField, number | null>;

describe("meanMetrics", () => {
	const base = (over: Partial<Metrics>): Metrics => ({
		receipts: 10,
		goldLines: 30,
		predictedLines: 30,
		hardFailureRate: 0,
		receiptExactRate: 0,
		lineRecall: 1,
		linePrecision: 1,
		lineF1: 1,
		droppedLineRate: 0,
		extraLineRate: 0,
		lineExactRate: 1,
		totalPaidExactRate: 1,
		dateExactRate: 1,
		storeMatchRate: 1,
		fieldAccuracy: emptyFieldAccuracy,
		reconcilePassRate: 1,
		costUsdPerReceipt: 0.02,
		latencyMsP50: 100,
		latencyMsP95: 200,
		...over,
	});

	it("returns a single repeat's metrics unchanged, as a fresh object", () => {
		const only = base({ lineF1: 0.9 });
		expect(meanMetrics([only])).toEqual(only);
		expect(meanMetrics([only])).not.toBe(only);
	});

	it("averages across repeats rather than pooling them", () => {
		const averaged = meanMetrics([
			base({ lineF1: 1, costUsdPerReceipt: 0.02 }),
			base({ lineF1: 0.8, costUsdPerReceipt: 0.04 }),
		]);
		expect(averaged.lineF1).toBeCloseTo(0.9, 10);
		expect(averaged.costUsdPerReceipt).toBeCloseTo(0.03, 10);
		// A count is the same in every repeat, so its mean is that count — a
		// sum here would report twice the corpus.
		expect(averaged.receipts).toBe(10);
		expect(averaged.goldLines).toBe(30);
	});

	it("averages only the repeats that produced a value, and keeps null when none did", () => {
		const averaged = meanMetrics([
			base({ lineF1: 1, latencyMsP50: null }),
			base({ lineF1: null, latencyMsP50: null }),
		]);
		expect(averaged.lineF1).toBe(1);
		expect(averaged.latencyMsP50).toBe(null);
	});

	it("refuses an empty list rather than inventing a zero", () => {
		expect(() => meanMetrics([])).toThrow(/at least one repeat/);
	});

	it("averages fieldAccuracy per field, skipping a repeat that never scored it", () => {
		const fa = (over: Partial<Record<ScoredField, number | null>>) =>
			({ ...emptyFieldAccuracy, ...over }) as Metrics["fieldAccuracy"];
		const averaged = meanMetrics([
			base({ fieldAccuracy: fa({ storeName: 1, transactionDate: 0.5 }) }),
			base({ fieldAccuracy: fa({ storeName: 0.6, transactionDate: null }) }),
		]);
		expect(averaged.fieldAccuracy.storeName).toBeCloseTo(0.8, 10);
		// Only one repeat scored `transactionDate`, so the mean is that
		// repeat's value, not halved by the repeat that never attempted it.
		expect(averaged.fieldAccuracy.transactionDate).toBe(0.5);
	});
});
