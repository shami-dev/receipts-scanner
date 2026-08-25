/**
 * Turns a set of scored dev runs into the routing table — the ranking rules
 * live here, in one pure function over already-scored receipts, so they can
 * be unit-tested without a corpus, a network call or a run on disk.
 *
 * The rules are pre-registered (clean-experiment rule 6) rather than chosen
 * after looking at the numbers:
 *
 * - **Primary metric is `lineF1`.** The bench's headline metric elsewhere is
 *   `receiptExact`, and it is the wrong instrument here: a class holds 1-10
 *   dev receipts, `receiptExact` is 0 for nearly every config on nearly
 *   every receipt, and a metric that cannot separate the candidates cannot
 *   choose between them. `lineF1` is micro-averaged over lines — hundreds of
 *   observations per class instead of a handful — so it still has resolution
 *   at this n. Every other metric is reported, none is ranked on.
 * - **A candidate must cover the whole class to win it.** The denominator is
 *   the class's dev receipts, counted from the corpus and not from any run.
 *   A config that skipped an input (an adapter refusing a 10,000px-tall PNG)
 *   is listed with its coverage and excluded from selection — it has not
 *   solved that class, and ranking it on the subset it did accept is exactly
 *   the sub-setting bias `bench compare` already refuses elsewhere.
 * - **A lead inside the tie band is not a lead.** Two points of `lineF1`
 *   over 10 receipts is well inside run-to-run spread, so candidates within
 *   `ACCURACY_TIE_BAND` of the best are tied and broken on cost, then
 *   latency, then config id for determinism.
 * - **A winner still has to survive the paired test.** Picking the top of a
 *   ranking says nothing about whether the gap is real, so each class also
 *   carries a paired bootstrap of the winner against its runner-up on
 *   per-receipt `lineF1` (clean-experiment rule 5). At these n the interval
 *   will usually straddle zero; the report says so rather than dressing a
 *   tie up as a choice.
 * - **Value is `lineF1` per dollar**, over candidates with a known non-zero
 *   cost. It is a ratio, so it will happily crown a much *less* accurate
 *   config that is much cheaper; that is the question "accuracy per euro"
 *   asks, and the absolute `lineF1` sits in the next column so the reader
 *   sees the trade rather than just its quotient.
 */

import type { InputClass } from "./input-class";
import type { RouteTarget } from "./routing";
import {
	lineF1Metric,
	type Metrics,
	metricsFor,
	type PairedComparison,
	pairedBootstrap,
	pairScores,
	type ReceiptScore,
} from "./score";

/** `lineF1` points within which two candidates are treated as indistinguishable. */
export const ACCURACY_TIE_BAND = 0.02;

export const PRIMARY_METRIC = "lineF1";

export type CandidateRun = {
	runId: string;
	target: RouteTarget;
	/** Per-receipt scores from `scoreRun` — one entry per receipt the run actually extracted. */
	scores: readonly ReceiptScore[];
};

export type ClassCandidate = {
	runId: string;
	target: RouteTarget;
	/** Receipts of this class the run scored, over the class's total dev membership. */
	covered: number;
	classSize: number;
	/** False when the config skipped part of the class — reported, never selected. */
	eligible: boolean;
	metrics: Metrics;
	/** `lineF1` per dollar per receipt; null when cost is unknown or zero. */
	valuePerUsd: number | null;
	/** Fields this config's schema cannot express, which is what makes its oracle column not like-for-like. */
	notAttempted: readonly string[];
	/** This candidate's per-receipt scores within the class — what the paired test resamples. */
	scores: readonly ReceiptScore[];
};

export type ClassDerivation = {
	inputClass: InputClass;
	classSize: number;
	candidates: ClassCandidate[];
	accuracyWinner: ClassCandidate | null;
	valueWinner: ClassCandidate | null;
	/** The accuracy winner against the next eligible candidate, paired on receipt id. Null when there is no second candidate. */
	winnerMargin: {
		runnerUp: RouteTarget;
		comparison: PairedComparison;
	} | null;
	/** Why a winner is missing, or why one was picked on thin evidence. Rendered into the report verbatim. */
	notes: string[];
};

function accuracyOf(candidate: ClassCandidate): number {
	return candidate.metrics.lineF1 ?? 0;
}

/**
 * Best `lineF1`, then cheapest, then fastest, then config id. Everything
 * after the first key exists so that the choice is reproducible rather than
 * dependent on the order runs happened to be listed in.
 */
function betterOnAccuracy(a: ClassCandidate, b: ClassCandidate): number {
	const byAccuracy = accuracyOf(b) - accuracyOf(a);
	if (Math.abs(byAccuracy) > ACCURACY_TIE_BAND) return byAccuracy;

	const costA = a.metrics.costUsdPerReceipt ?? Number.POSITIVE_INFINITY;
	const costB = b.metrics.costUsdPerReceipt ?? Number.POSITIVE_INFINITY;
	if (costA !== costB) return costA - costB;

	const latencyA = a.metrics.latencyMsP50 ?? Number.POSITIVE_INFINITY;
	const latencyB = b.metrics.latencyMsP50 ?? Number.POSITIVE_INFINITY;
	if (latencyA !== latencyB) return latencyA - latencyB;

	return a.runId.localeCompare(b.runId);
}

function valueRatio(candidate: ClassCandidate): number {
	return candidate.valuePerUsd ?? Number.NEGATIVE_INFINITY;
}

function betterOnValue(a: ClassCandidate, b: ClassCandidate): number {
	const byValue = valueRatio(b) - valueRatio(a);
	if (byValue !== 0) return byValue;
	return betterOnAccuracy(a, b);
}

function candidateFor(
	run: CandidateRun,
	classMembers: readonly string[],
): ClassCandidate | null {
	const members = new Set(classMembers);
	const scores = run.scores.filter((score) => members.has(score.receiptId));
	if (scores.length === 0) return null;

	const metrics = metricsFor([...scores]);
	const cost = metrics.costUsdPerReceipt;
	const f1 = metrics.lineF1;
	return {
		runId: run.runId,
		target: run.target,
		covered: scores.length,
		classSize: classMembers.length,
		eligible: scores.length === classMembers.length,
		metrics,
		notAttempted: [...new Set(scores.flatMap((s) => s.notAttempted))].sort(),
		scores,
		valuePerUsd: cost !== null && cost > 0 && f1 !== null ? f1 / cost : null,
	};
}

/**
 * Derives one class's ranking. `classMembers` is every dev receipt id of
 * that class — including any no candidate managed to score, which is what
 * keeps a universally-skipped receipt visible as missing coverage instead of
 * silently leaving the denominator.
 */
export function deriveClass(
	inputClass: InputClass,
	classMembers: readonly string[],
	runs: readonly CandidateRun[],
): ClassDerivation {
	const candidates = runs
		.map((run) => candidateFor(run, classMembers))
		.filter((candidate): candidate is ClassCandidate => candidate !== null)
		.sort(betterOnAccuracy);

	const eligible = candidates.filter((candidate) => candidate.eligible);
	const accuracyWinner = eligible[0] ?? null;
	const valueWinner =
		[...eligible].sort(betterOnValue).find((c) => c.valuePerUsd !== null) ??
		null;

	const runnerUp = eligible[1] ?? null;
	const winnerMargin =
		accuracyWinner && runnerUp
			? {
					runnerUp: runnerUp.target,
					// a = runner-up, b = winner, so a positive meanDiff is the
					// winner's lead — the same orientation `bench compare` uses.
					comparison: pairedBootstrap(
						pairScores(runnerUp.scores, accuracyWinner.scores, lineF1Metric),
					),
				}
			: null;

	const notes: string[] = [];
	if (candidates.length === 0) {
		notes.push(
			"no dev run scored any receipt of this class — routing falls back to the table's default config.",
		);
	} else if (eligible.length === 0) {
		notes.push(
			`every candidate skipped part of this class (best coverage ${Math.max(...candidates.map((c) => c.covered))}/${classMembers.length}), so none is eligible to win it.`,
		);
	}
	if (classMembers.length > 0 && classMembers.length < 3) {
		notes.push(
			`this class has ${classMembers.length} dev receipt(s); its winner rests on that much evidence and no more.`,
		);
	}
	if (winnerMargin) {
		const [low, high] = winnerMargin.comparison.ci95;
		if (low <= 0 && high >= 0) {
			notes.push(
				"the winner's lead over the runner-up does not clear its own 95% interval — on this evidence the top two are indistinguishable, and the route is a tie broken by the rules above rather than a measured preference.",
			);
		}
	}
	if (accuracyWinner && eligible.length === 1) {
		notes.push(
			"only one candidate covered the whole class, so this is an unopposed winner rather than a measured lead.",
		);
	}
	const skipped = candidates.filter((c) => !c.eligible);
	if (skipped.length > 0) {
		notes.push(
			`${skipped.length} candidate(s) listed but not selectable — incomplete coverage of the class.`,
		);
	}
	// A config that cannot express savings or discounts has less for the
	// oracles to catch, so it passes them more easily than one that attempts
	// those fields and gets them wrong. Where the class mixes the two, the
	// reconcile column is not a like-for-like comparison — PR #30's
	// `not-attempted` asymmetry, showing up again one report further on.
	const expressive = candidates.filter((c) => c.notAttempted.length === 0);
	if (expressive.length > 0 && expressive.length < candidates.length) {
		notes.push(
			"this class mixes configs that attempt every canonical field with fixed-schema ones that cannot express some of them; the latter give the reconciliation oracles less to catch, so read the reconcile column per config rather than as a ranking.",
		);
	}
	if (valueWinner && candidates.some((c) => c.valuePerUsd === null)) {
		notes.push(
			"candidates with no recorded cost are excluded from the accuracy-per-euro ranking.",
		);
	}

	return {
		inputClass,
		classSize: classMembers.length,
		candidates,
		accuracyWinner,
		valueWinner,
		winnerMargin,
		notes,
	};
}

export function deriveAllClasses(
	membership: ReadonlyMap<InputClass, readonly string[]>,
	runs: readonly CandidateRun[],
): ClassDerivation[] {
	return [...membership.entries()].map(([inputClass, members]) =>
		deriveClass(inputClass, members, runs),
	);
}
