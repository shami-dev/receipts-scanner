/**
 * Aggregates per-receipt scores into the metrics the report prints — overall
 * and, more importantly, per stratum. bench/README.md: "94% overall is not
 * actionable; 99% on text-layer PDFs, 71% on faded thermal" is. A receipt
 * carries several stratum tags and contributes to every one of them, so the
 * per-stratum rows overlap by design and their receipt counts do not sum to
 * the corpus size.
 *
 * All line-level rates are micro-averaged (pooled over lines, not averaged
 * over receipts), so a 23-line receipt weighs more than a 5-line one — which
 * is the right weighting for "how many lines did we read correctly", and the
 * wrong one for "how many receipts came out clean". The latter is
 * `receiptExactRate`, which is macro by construction.
 */

import {
	isFailure,
	LINE_FIELDS,
	RECEIPT_FIELDS,
	type ReceiptField,
	type ScoredField,
} from "./fields";
import { type FieldTally, type ReceiptScore, tallyAccuracy } from "./receipt";

export type Metrics = {
	receipts: number;
	goldLines: number;
	predictedLines: number;
	hardFailureRate: number;
	receiptExactRate: number;
	lineRecall: number | null;
	linePrecision: number | null;
	lineF1: number | null;
	/** Unmatched gold lines / gold lines — the metric that explains "poor on larger receipts". */
	droppedLineRate: number | null;
	/** Unmatched predicted lines, over *gold* lines so drops and hallucinations share one scale. */
	extraLineRate: number | null;
	/** Gold lines matched with every scored field correct. A dropped line is not exact. */
	lineExactRate: number | null;
	totalPaidExactRate: number | null;
	dateExactRate: number | null;
	storeMatchRate: number | null;
	/** null where a field was never scored (not attempted, or not applicable on any line). */
	fieldAccuracy: Record<ScoredField, number | null>;
	reconcilePassRate: number;
	costUsdPerReceipt: number | null;
	latencyMsP50: number | null;
	latencyMsP95: number | null;
};

export type OracleAgreement = {
	/** Receipts with a prediction to run the oracles on; hard failures are excluded and counted separately. */
	receipts: number;
	hardFailures: number;
	reconcileOkAndExact: number;
	reconcileOkAndNotExact: number;
	reconcileFailAndExact: number;
	reconcileFailAndNotExact: number;
	/** Of the receipts the oracles flag, the share that really are wrong. */
	flagPrecision: number | null;
	/** Of the receipts that really are wrong, the share the oracles flag. */
	flagRecall: number | null;
};

export type Aggregate = {
	overall: Metrics;
	byStratum: { stratum: string; metrics: Metrics }[];
	oracleAgreement: OracleAgreement;
	notAttempted: ScoredField[];
};

function ratio(numerator: number, denominator: number): number | null {
	return denominator === 0 ? null : numerator / denominator;
}

function sumTallies(tallies: FieldTally[]): FieldTally {
	return tallies.reduce<FieldTally>(
		(acc, tally) => ({
			correct: acc.correct + tally.correct,
			wrong: acc.wrong + tally.wrong,
			missing: acc.missing + tally.missing,
			fabricated: acc.fabricated + tally.fabricated,
			notAttempted: acc.notAttempted + tally.notAttempted,
			notApplicable: acc.notApplicable + tally.notApplicable,
		}),
		{
			correct: 0,
			wrong: 0,
			missing: 0,
			fabricated: 0,
			notAttempted: 0,
			notApplicable: 0,
		},
	);
}

/** Nearest-rank percentile. n is small (13 or 26 receipts); interpolation would imply precision that isn't there. */
export function percentile(values: number[], p: number): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const rank = Math.ceil((p / 100) * sorted.length);
	return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1];
}

function receiptFieldRate(
	scores: ReceiptScore[],
	field: ReceiptField,
): number | null {
	let correct = 0;
	let scored = 0;
	for (const score of scores) {
		const verdict = score.receiptFields[field];
		if (verdict === "correct") {
			correct += 1;
			scored += 1;
		} else if (isFailure(verdict)) {
			scored += 1;
		}
	}
	return ratio(correct, scored);
}

export function metricsFor(scores: ReceiptScore[]): Metrics {
	const receipts = scores.length;
	const goldLines = scores.reduce((sum, s) => sum + s.goldLineCount, 0);
	const predictedLines = scores.reduce(
		(sum, s) => sum + s.predictedLineCount,
		0,
	);
	const matched = scores.reduce((sum, s) => sum + s.matchedLineCount, 0);
	const dropped = scores.reduce((sum, s) => sum + s.droppedLineCount, 0);
	const extra = scores.reduce((sum, s) => sum + s.extraLineCount, 0);
	const exactLines = scores.reduce((sum, s) => sum + s.exactLineCount, 0);

	const recall = ratio(matched, goldLines);
	const precision = ratio(matched, predictedLines);
	const f1 =
		recall === null || precision === null || recall + precision === 0
			? null
			: (2 * recall * precision) / (recall + precision);

	const fieldAccuracy = {} as Record<ScoredField, number | null>;
	for (const field of LINE_FIELDS) {
		fieldAccuracy[field] = tallyAccuracy(
			sumTallies(scores.map((s) => s.lineFields[field])),
		);
	}
	for (const field of RECEIPT_FIELDS) {
		fieldAccuracy[field] = receiptFieldRate(scores, field);
	}

	const costs = scores
		.map((s) => s.costUsd)
		.filter((c): c is number => c !== undefined);
	const latencies = scores
		.map((s) => s.latencyMs)
		.filter((l): l is number => l !== undefined);

	return {
		receipts,
		goldLines,
		predictedLines,
		hardFailureRate:
			receipts === 0
				? 0
				: scores.filter((s) => s.hardFailure !== null).length / receipts,
		receiptExactRate:
			receipts === 0
				? 0
				: scores.filter((s) => s.receiptExact).length / receipts,
		lineRecall: recall,
		linePrecision: precision,
		lineF1: f1,
		droppedLineRate: ratio(dropped, goldLines),
		extraLineRate: ratio(extra, goldLines),
		lineExactRate: ratio(exactLines, goldLines),
		totalPaidExactRate: receiptFieldRate(scores, "totalPaidCents"),
		dateExactRate: receiptFieldRate(scores, "transactionDate"),
		storeMatchRate: receiptFieldRate(scores, "storeName"),
		fieldAccuracy,
		reconcilePassRate:
			receipts === 0
				? 0
				: scores.filter((s) => s.reconcile?.ok === true).length / receipts,
		costUsdPerReceipt:
			costs.length === 0
				? null
				: costs.reduce((sum, c) => sum + c, 0) / costs.length,
		latencyMsP50: percentile(latencies, 50),
		latencyMsP95: percentile(latencies, 95),
	};
}

/**
 * The analysis worth more than the leaderboard: how well the free oracles
 * predict real correctness. Strong agreement means an unlimited *unlabelled*
 * corpus becomes scoreable, and the app can ship exception-based review that
 * surfaces only the receipts that fail a check.
 *
 * Hard failures are excluded rather than counted as detected errors — an
 * unparseable response is caught by the runner, not by the oracles, and
 * including it would flatter the oracle's recall.
 */
export function oracleAgreementFor(scores: ReceiptScore[]): OracleAgreement {
	const scored = scores.filter((s) => s.reconcile !== null);
	let okExact = 0;
	let okNotExact = 0;
	let failExact = 0;
	let failNotExact = 0;

	for (const score of scored) {
		const ok = score.reconcile?.ok === true;
		if (ok && score.receiptExact) okExact += 1;
		else if (ok) okNotExact += 1;
		else if (score.receiptExact) failExact += 1;
		else failNotExact += 1;
	}

	return {
		receipts: scored.length,
		hardFailures: scores.length - scored.length,
		reconcileOkAndExact: okExact,
		reconcileOkAndNotExact: okNotExact,
		reconcileFailAndExact: failExact,
		reconcileFailAndNotExact: failNotExact,
		flagPrecision: ratio(failNotExact, failNotExact + failExact),
		flagRecall: ratio(failNotExact, failNotExact + okNotExact),
	};
}

/**
 * The headline scalar metrics a multi-repeat run summarises *across* its
 * repeats. A fixed allow-list, not "every number on `Metrics`": the nested
 * `fieldAccuracy` map and the structural counts (`receipts`, `goldLines`,
 * `predictedLines`) are not run-to-run noise and would only clutter the
 * spread footnote.
 */
export const REPEAT_METRIC_KEYS = [
	"hardFailureRate",
	"receiptExactRate",
	"lineRecall",
	"linePrecision",
	"lineF1",
	"droppedLineRate",
	"extraLineRate",
	"lineExactRate",
	"totalPaidExactRate",
	"dateExactRate",
	"storeMatchRate",
	"reconcilePassRate",
	"costUsdPerReceipt",
	"latencyMsP50",
	"latencyMsP95",
] as const satisfies readonly (keyof Metrics)[];

export type RepeatMetricKey = (typeof REPEAT_METRIC_KEYS)[number];

export type MetricSpread = {
	/** Number of *repeats* scored — never a receipt count. 1 for every stored run today. */
	n: number;
	/** Unweighted arithmetic mean of the per-repeat values. `null` if no repeat produced a value. */
	mean: number | null;
	min: number | null;
	max: number | null;
	/**
	 * `max − min` across repeats. A **range** — not a standard deviation and not
	 * a confidence interval; nothing here converts it to σ, a standard error or
	 * a CI. `0` for a single repeat, `null` when no repeat produced a value.
	 */
	spread: number | null;
};

export type RepeatAggregate = {
	/** Number of repeats aggregated. */
	n: number;
	byMetric: Record<RepeatMetricKey, MetricSpread>;
};

/**
 * One `Metrics` averaged across a run's repeats — every numeric field is the
 * unweighted mean of the per-repeat values, `null` where no repeat produced
 * one.
 *
 * Deliberately **not** `metricsFor(everyRepeatsScoresConcatenated)`: pooling
 * every repeat's lines into one micro-average would weight a repeat that
 * happened to emit more lines more heavily, and it is the same "score each
 * repeat to completion, then average" rule `summarizeRepeats` and the report
 * footnote already commit to. A single-repeat run returns a shallow copy of
 * its own metrics.
 *
 * Counts (`receipts`, `goldLines`) are averaged by the same rule rather than
 * summed — every repeat sees the same receipts, so the mean *is* the count,
 * and a sum would silently multiply the corpus by the repeat count.
 */
export function meanMetrics(perRepeat: readonly Metrics[]): Metrics {
	if (perRepeat.length === 0) {
		throw new Error("meanMetrics needs at least one repeat's metrics");
	}
	const first = perRepeat[0] as Metrics;
	if (perRepeat.length === 1) return { ...first };

	const meanOf = (pick: (m: Metrics) => number | null): number | null => {
		const values = perRepeat
			.map(pick)
			.filter((v): v is number => typeof v === "number");
		return values.length === 0
			? null
			: values.reduce((sum, v) => sum + v, 0) / values.length;
	};
	const meanRequired = (pick: (m: Metrics) => number): number =>
		perRepeat.reduce((sum, m) => sum + pick(m), 0) / perRepeat.length;

	const fieldAccuracy = {} as Record<ScoredField, number | null>;
	for (const field of Object.keys(first.fieldAccuracy) as ScoredField[]) {
		fieldAccuracy[field] = meanOf((m) => m.fieldAccuracy[field] ?? null);
	}

	return {
		receipts: meanRequired((m) => m.receipts),
		goldLines: meanRequired((m) => m.goldLines),
		predictedLines: meanRequired((m) => m.predictedLines),
		hardFailureRate: meanRequired((m) => m.hardFailureRate),
		receiptExactRate: meanRequired((m) => m.receiptExactRate),
		lineRecall: meanOf((m) => m.lineRecall),
		linePrecision: meanOf((m) => m.linePrecision),
		lineF1: meanOf((m) => m.lineF1),
		droppedLineRate: meanOf((m) => m.droppedLineRate),
		extraLineRate: meanOf((m) => m.extraLineRate),
		lineExactRate: meanOf((m) => m.lineExactRate),
		totalPaidExactRate: meanOf((m) => m.totalPaidExactRate),
		dateExactRate: meanOf((m) => m.dateExactRate),
		storeMatchRate: meanOf((m) => m.storeMatchRate),
		fieldAccuracy,
		reconcilePassRate: meanRequired((m) => m.reconcilePassRate),
		costUsdPerReceipt: meanOf((m) => m.costUsdPerReceipt),
		latencyMsP50: meanOf((m) => m.latencyMsP50),
		latencyMsP95: meanOf((m) => m.latencyMsP95),
	};
}

/**
 * Summarise one `Metrics` per repeat into a mean/min/max/spread/n per headline
 * metric. Each repeat is scored to completion *first* (by `scoreArtifacts`), so
 * a rate here is macro-averaged across repeats — deliberately not the same as
 * pooling every line from every repeat, because equal weight per repeat is what
 * makes the spread readable as run-to-run variation.
 */
export function summarizeRepeats(
	perRepeat: readonly Metrics[],
): RepeatAggregate {
	const n = perRepeat.length;
	const byMetric = {} as Record<RepeatMetricKey, MetricSpread>;
	for (const key of REPEAT_METRIC_KEYS) {
		const values = perRepeat
			.map((m) => m[key])
			.filter((v): v is number => typeof v === "number");
		if (values.length === 0) {
			byMetric[key] = { n, mean: null, min: null, max: null, spread: null };
			continue;
		}
		const min = Math.min(...values);
		const max = Math.max(...values);
		byMetric[key] = {
			n,
			mean: values.reduce((sum, v) => sum + v, 0) / values.length,
			min,
			max,
			spread: max - min,
		};
	}
	return { n, byMetric };
}

export function aggregate(scores: ReceiptScore[]): Aggregate {
	const strata = [...new Set(scores.flatMap((s) => s.strata))].sort();
	const notAttempted = [
		...new Set(scores.flatMap((s) => s.notAttempted)),
	].sort();

	return {
		overall: metricsFor(scores),
		byStratum: strata.map((stratum) => ({
			stratum,
			metrics: metricsFor(scores.filter((s) => s.strata.includes(stratum))),
		})),
		oracleAgreement: oracleAgreementFor(scores),
		notAttempted,
	};
}
