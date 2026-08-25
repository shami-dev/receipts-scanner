/**
 * Scores an unlabelled receipt by the reconciliation oracles alone — no
 * gold, so no line alignment and no field-level accuracy, only what
 * `reconcileReceipt()` can check on the prediction by itself: does the
 * math hold together. `bench/README.md`'s "how many receipts actually need
 * hand-verifying" note is what this exists to cash in: statistical power
 * over `reconcilePassRate` at a scale the ~40-receipt gold set cannot reach.
 *
 * Grouped by `InputClass` rather than by gold `strata` — an unlabelled
 * receipt has no strata to group by, and `InputClass` is computed from the
 * input alone (see `input-class.ts`), which is exactly the property that
 * makes it available here.
 */

import type { ReconciliationOracle } from "../../../app/lib/reconciliation";
import type { InputClass } from "../input-class";
import { reconcileCanonicalReceipt } from "../reconcile";
import type { HardFailureKind, Prediction } from "./receipt";

export type UnlabelledScore = {
	receiptId: string;
	inputClass: InputClass;
	hardFailure: HardFailureKind | null;
	predictedLineCount: number;
	/** Oracles run on the prediction. null when there was no prediction to run them on. */
	reconcile: { ok: boolean; failedOracles: ReconciliationOracle[] } | null;
	costUsd?: number;
	latencyMs?: number;
};

export function scoreUnlabelledReceipt(
	receiptId: string,
	inputClass: InputClass,
	prediction: Prediction,
): UnlabelledScore {
	const base = {
		receiptId,
		inputClass,
		costUsd: prediction.costUsd,
		latencyMs: prediction.latencyMs,
	};

	if (prediction.receipt === null) {
		return {
			...base,
			hardFailure: prediction.failure?.kind ?? "invalid-json",
			predictedLineCount: 0,
			reconcile: null,
		};
	}

	const reconciled = reconcileCanonicalReceipt(prediction.receipt);
	return {
		...base,
		hardFailure: null,
		predictedLineCount: prediction.receipt.items.length,
		reconcile: {
			ok: reconciled.ok,
			failedOracles: [...new Set(reconciled.failures.map((f) => f.oracle))],
		},
	};
}

export type UnlabelledMetrics = {
	receipts: number;
	hardFailureRate: number;
	reconcilePassRate: number;
	predictedLinesPerReceipt: number | null;
	costUsdPerReceipt: number | null;
	latencyMsP50: number | null;
	latencyMsP95: number | null;
};

function ratio(numerator: number, denominator: number): number | null {
	return denominator === 0 ? null : numerator / denominator;
}

/** Nearest-rank percentile — same choice as the labelled aggregate, for the same reason: small n should not imply false precision. */
function percentile(values: number[], p: number): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const rank = Math.ceil((p / 100) * sorted.length);
	return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1];
}

export function metricsForUnlabelled(
	scores: readonly UnlabelledScore[],
): UnlabelledMetrics {
	const receipts = scores.length;
	const costs = scores
		.map((s) => s.costUsd)
		.filter((c): c is number => c !== undefined);
	const latencies = scores
		.map((s) => s.latencyMs)
		.filter((l): l is number => l !== undefined);

	return {
		receipts,
		hardFailureRate:
			receipts === 0
				? 0
				: scores.filter((s) => s.hardFailure !== null).length / receipts,
		reconcilePassRate:
			receipts === 0
				? 0
				: scores.filter((s) => s.reconcile?.ok === true).length / receipts,
		predictedLinesPerReceipt: ratio(
			scores.reduce((sum, s) => sum + s.predictedLineCount, 0),
			receipts,
		),
		costUsdPerReceipt:
			costs.length === 0
				? null
				: costs.reduce((sum, c) => sum + c, 0) / costs.length,
		latencyMsP50: percentile(latencies, 50),
		latencyMsP95: percentile(latencies, 95),
	};
}

export type UnlabelledAggregate = {
	overall: UnlabelledMetrics;
	byInputClass: { inputClass: InputClass; metrics: UnlabelledMetrics }[];
};

export function aggregateUnlabelled(
	scores: readonly UnlabelledScore[],
): UnlabelledAggregate {
	const classes = [...new Set(scores.map((s) => s.inputClass))].sort();
	return {
		overall: metricsForUnlabelled(scores),
		byInputClass: classes.map((inputClass) => ({
			inputClass,
			metrics: metricsForUnlabelled(
				scores.filter((s) => s.inputClass === inputClass),
			),
		})),
	};
}
