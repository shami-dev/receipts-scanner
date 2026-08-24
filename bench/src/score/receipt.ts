/**
 * Scores one prediction against one gold receipt: align the lines, compare
 * the fields of each matched pair, compare the receipt-level fields, and run
 * the reconciliation oracles on the *prediction* (which needs no label at
 * all — that is the whole point of oracle scoring, and the labelled corpus
 * is what calibrates it).
 *
 * Per-field accuracy here is conditional on the line having been found: it
 * is computed over matched pairs only. A model that silently drops the lines
 * it cannot read would otherwise look more accurate the worse it gets, so
 * `droppedLineRate` must always be read next to it — the report prints them
 * side by side for that reason.
 */

import type { ReconciliationOracle } from "../../../app/lib/reconciliation";
import { reconcileCanonicalReceipt } from "../reconcile";
import type { CanonicalReceipt } from "../schema";
import { type Alignment, alignLines } from "./assign";
import {
	type CompareOptions,
	compareLine,
	compareReceiptFields,
	type FieldVerdict,
	HEADLINE_RECEIPT_FIELDS,
	isFailure,
	LINE_FIELDS,
	type LineField,
	notAttemptedFields,
	RECEIPT_FIELDS,
	type ReceiptField,
	type ScoredField,
} from "./fields";

/** Why a config produced no parseable receipt at all — counted, never silently dropped. */
export type HardFailureKind =
	| "transport"
	| "invalid-json"
	| "schema"
	| "refusal";

export type Prediction = {
	/** null when the call failed or its output did not validate. */
	receipt: CanonicalReceipt | null;
	failure?: { kind: HardFailureKind; message: string };
	costUsd?: number;
	latencyMs?: number;
};

export type FieldTally = {
	correct: number;
	wrong: number;
	missing: number;
	fabricated: number;
	notAttempted: number;
	notApplicable: number;
};

export type ReceiptScore = {
	receiptId: string;
	/** Every stratum tag this receipt carries; a receipt contributes to each of them. */
	strata: string[];
	hardFailure: HardFailureKind | null;
	goldLineCount: number;
	predictedLineCount: number;
	matchedLineCount: number;
	droppedLineCount: number;
	extraLineCount: number;
	/** Matched lines whose every scored field is correct. */
	exactLineCount: number;
	lineFields: Record<LineField, FieldTally>;
	receiptFields: Record<ReceiptField, FieldVerdict>;
	receiptExact: boolean;
	/** Oracles run on the prediction. null when there was no prediction to run them on. */
	reconcile: { ok: boolean; failedOracles: ReconciliationOracle[] } | null;
	notAttempted: ScoredField[];
	costUsd?: number;
	latencyMs?: number;
	/** Kept for the by-eye spot check the plan requires; never written to a committed report. */
	alignment: Alignment | null;
};

function emptyTally(): FieldTally {
	return {
		correct: 0,
		wrong: 0,
		missing: 0,
		fabricated: 0,
		notAttempted: 0,
		notApplicable: 0,
	};
}

function emptyLineTallies(): Record<LineField, FieldTally> {
	return Object.fromEntries(
		LINE_FIELDS.map((field) => [field, emptyTally()]),
	) as Record<LineField, FieldTally>;
}

function record(tally: FieldTally, verdict: FieldVerdict): void {
	switch (verdict) {
		case "correct":
			tally.correct += 1;
			break;
		case "wrong":
			tally.wrong += 1;
			break;
		case "missing":
			tally.missing += 1;
			break;
		case "fabricated":
			tally.fabricated += 1;
			break;
		case "not-attempted":
			tally.notAttempted += 1;
			break;
		case "not-applicable":
			tally.notApplicable += 1;
			break;
	}
}

export type GoldEntry = {
	id: string;
	strata: string[];
	truth: CanonicalReceipt;
};

export function scoreReceipt(
	gold: GoldEntry,
	prediction: Prediction,
	options: CompareOptions,
): ReceiptScore {
	const notAttempted = notAttemptedFields(options);
	const base = {
		receiptId: gold.id,
		strata: [...gold.strata],
		goldLineCount: gold.truth.items.length,
		notAttempted,
		costUsd: prediction.costUsd,
		latencyMs: prediction.latencyMs,
	};

	if (prediction.receipt === null) {
		// A hard failure is a total loss on this receipt: every line dropped,
		// every receipt field missing. Scoring it as "no data" instead would
		// let an adapter that refuses the hard receipts outrank one that tries.
		return {
			...base,
			hardFailure: prediction.failure?.kind ?? "invalid-json",
			predictedLineCount: 0,
			matchedLineCount: 0,
			droppedLineCount: gold.truth.items.length,
			extraLineCount: 0,
			exactLineCount: 0,
			lineFields: emptyLineTallies(),
			receiptFields: Object.fromEntries(
				RECEIPT_FIELDS.map((field) => [
					field,
					notAttempted.includes(field) ? "not-attempted" : "missing",
				]),
			) as Record<ReceiptField, FieldVerdict>,
			receiptExact: false,
			reconcile: null,
			alignment: null,
		};
	}

	const predicted = prediction.receipt;
	const alignment = alignLines(
		gold.truth.items,
		predicted.items,
		options.discountConvention,
	);

	const lineFields = emptyLineTallies();
	let exactLineCount = 0;
	for (const pair of alignment.matched) {
		const verdicts = compareLine(
			gold.truth.items[pair.goldIndex],
			predicted.items[pair.predictedIndex],
			options,
		);
		let lineExact = true;
		for (const field of LINE_FIELDS) {
			const verdict = verdicts[field];
			record(lineFields[field], verdict);
			if (isFailure(verdict)) lineExact = false;
		}
		if (lineExact) exactLineCount += 1;
	}

	const receiptFields = compareReceiptFields(gold.truth, predicted, options);
	const headlineOk = HEADLINE_RECEIPT_FIELDS.every(
		(field) => !isFailure(receiptFields[field]),
	);
	const linesOk =
		alignment.droppedGold.length === 0 &&
		alignment.extraPredicted.length === 0 &&
		exactLineCount === alignment.matched.length;

	const reconciled = reconcileCanonicalReceipt(predicted);

	return {
		...base,
		hardFailure: null,
		predictedLineCount: predicted.items.length,
		matchedLineCount: alignment.matched.length,
		droppedLineCount: alignment.droppedGold.length,
		extraLineCount: alignment.extraPredicted.length,
		exactLineCount,
		lineFields,
		receiptFields,
		receiptExact: headlineOk && linesOk,
		reconcile: {
			ok: reconciled.ok,
			failedOracles: [...new Set(reconciled.failures.map((f) => f.oracle))],
		},
		alignment,
	};
}

/** Accuracy over the verdicts that count: correct / (correct + wrong + missing + fabricated). */
export function tallyAccuracy(tally: FieldTally): number | null {
	const scored = tally.correct + tally.wrong + tally.missing + tally.fabricated;
	return scored === 0 ? null : tally.correct / scored;
}
