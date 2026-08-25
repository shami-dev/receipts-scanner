/**
 * Paired statistics for a head-to-head between two configs — clean-experiment
 * rule 5 ("comparisons are paired on receipt id: mean paired difference with
 * a bootstrap 95% CI over receipts, plus win/loss/tie counts... this is what
 * keeps 'the new model is 3 points better' honest at n = 26"). Pure and
 * seeded, so a comparison is exactly reproducible from the two scored runs —
 * no network call, no corpus needed to unit-test it (see fixtures.ts).
 *
 * The primary metric is `receiptExact`: bench/README.md calls it "the
 * strictest, most honest headline", and it is the one metric every adapter
 * in the roster can produce regardless of `discountConvention` or
 * `notAttemptedFields` — a per-field accuracy comparison would have to
 * account for two configs attempting different field sets, which the report
 * already flags as a caveat rather than silently averaging over.
 */

import type { ReceiptScore } from "./receipt";

export type MetricExtractor = (score: ReceiptScore) => number;

/** `receiptExact` as 1/0 — see the module doc for why this is the default primary metric. */
export const receiptExactMetric: MetricExtractor = (score) =>
	score.receiptExact ? 1 : 0;

/**
 * Per-receipt line F1 (2m/(g+p)), for a comparison where `receiptExact` has
 * no resolution — a handful of receipts in one routing class, where every
 * config scores 0 and the pairing has nothing to say. Macro by construction
 * (each receipt counts once, whatever its length), unlike the micro-averaged
 * `lineF1` in `aggregate.ts`, because a paired test needs one number per
 * pair. A receipt with no gold lines and no predicted lines scores 1: two
 * configs that both correctly returned nothing agree.
 */
export const lineF1Metric: MetricExtractor = (score) => {
	const denominator = score.goldLineCount + score.predictedLineCount;
	if (denominator === 0) return 1;
	return (2 * score.matchedLineCount) / denominator;
};

export type Pair = { receiptId: string; a: number; b: number };

/**
 * Only receipts scored on *both* sides are comparable — a receipt one config
 * skipped (e.g. an image Anthropic's 8000px limit rejects) would otherwise
 * silently unbalance the pairing the bootstrap CI relies on.
 */
export function pairScores(
	scoresA: readonly ReceiptScore[],
	scoresB: readonly ReceiptScore[],
	metric: MetricExtractor = receiptExactMetric,
): Pair[] {
	const byIdB = new Map(scoresB.map((score) => [score.receiptId, score]));
	const pairs: Pair[] = [];
	for (const scoreA of scoresA) {
		const scoreB = byIdB.get(scoreA.receiptId);
		if (!scoreB) continue;
		pairs.push({
			receiptId: scoreA.receiptId,
			a: metric(scoreA),
			b: metric(scoreB),
		});
	}
	return pairs;
}

/** mulberry32 — small, deterministic, no dependency. Reproducibility (clean-experiment rule 2) needs a fixed seed, not `Math.random`. */
function mulberry32(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function mean(values: readonly number[]): number {
	return values.length === 0
		? 0
		: values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Nearest-rank percentile — same convention as `aggregate.ts`'s `percentile`, kept independent so this module has no cross-file dependency to break. */
function percentileOf(sorted: readonly number[], p: number): number {
	const rank = Math.ceil((p / 100) * sorted.length);
	return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] ?? 0;
}

export type PairedComparison = {
	n: number;
	meanA: number;
	meanB: number;
	/** B − A. Positive means B scores higher on average. */
	meanDiff: number;
	/** 95% bootstrap CI on `meanDiff`, over `iterations` paired resamples. */
	ci95: [number, number];
	/** B strictly better than A on this receipt. */
	wins: number;
	/** B strictly worse than A on this receipt. */
	losses: number;
	ties: number;
	iterations: number;
	seed: number;
};

const DEFAULT_ITERATIONS = 10_000;
/** Fixed, not random — clean-experiment rule 2 ("pinned everything"): a comparison must be exactly reproducible from its two run ids. */
const DEFAULT_SEED = 20260825;

export function pairedBootstrap(
	pairs: readonly Pair[],
	options: { iterations?: number; seed?: number } = {},
): PairedComparison {
	const iterations = options.iterations ?? DEFAULT_ITERATIONS;
	const seed = options.seed ?? DEFAULT_SEED;
	const n = pairs.length;

	if (n === 0) {
		return {
			n: 0,
			meanA: 0,
			meanB: 0,
			meanDiff: 0,
			ci95: [0, 0],
			wins: 0,
			losses: 0,
			ties: 0,
			iterations,
			seed,
		};
	}

	const diffs = pairs.map((p) => p.b - p.a);
	const meanA = mean(pairs.map((p) => p.a));
	const meanB = mean(pairs.map((p) => p.b));
	const meanDiff = mean(diffs);

	let wins = 0;
	let losses = 0;
	let ties = 0;
	for (const d of diffs) {
		if (d > 0) wins += 1;
		else if (d < 0) losses += 1;
		else ties += 1;
	}

	const rng = mulberry32(seed);
	const resampleMeans: number[] = [];
	for (let i = 0; i < iterations; i += 1) {
		let sum = 0;
		for (let j = 0; j < n; j += 1) {
			const index = Math.floor(rng() * n);
			sum += diffs[index] ?? 0;
		}
		resampleMeans.push(sum / n);
	}
	resampleMeans.sort((a, b) => a - b);

	return {
		n,
		meanA,
		meanB,
		meanDiff,
		ci95: [percentileOf(resampleMeans, 2.5), percentileOf(resampleMeans, 97.5)],
		wins,
		losses,
		ties,
		iterations,
		seed,
	};
}
