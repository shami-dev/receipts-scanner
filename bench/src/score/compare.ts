/**
 * Paired statistics for a head-to-head between two configs — clean-experiment
 * rule 5 ("comparisons are paired on receipt id: mean paired difference with
 * a bootstrap 95% CI over receipts, plus win/loss/tie counts... this is what
 * keeps 'the new model is 3 points better' honest at n = 26"). Pure and
 * seeded, so a comparison is exactly reproducible from the two scored runs —
 * no network call, no corpus needed to unit-test it (see fixtures.ts).
 *
 * Two metrics are wired (`cli/compare-args.ts` picks between them):
 * `receiptExact` — bench/README.md's "strictest, most honest headline", and
 * the one metric every adapter can produce regardless of `discountConvention`
 * or `notAttemptedFields` — and `lineF1`, the CLI default, because
 * `receiptExact` sits at 0.0% for nearly every dev config and so cannot
 * adjudicate a dev comparison at all. A per-field accuracy comparison is still
 * out: it would have to account for two configs attempting different field
 * sets, which the report flags as a caveat rather than silently averaging.
 */

import type { ReceiptScore } from "./receipt";

export type MetricExtractor = (score: ReceiptScore) => number;

/** `receiptExact` as 1/0 — the strictest metric, and the CLI's `--metric receiptExact`. */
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
 *
 * The CLI pairs through `meanPerReceipt` + `pairMeans` now (it has to average
 * across repeats first); this is the single-repeat reference the tests pin and
 * `pairMeans` mirrors — kept, not called from `cli/compare.ts`.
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

/**
 * Per-receipt mean of `metric` across a run's repeats — the noise-reduced
 * per-receipt value a `--repeat 3` run exists to produce. Averaging *before*
 * the bootstrap is the point: it shrinks the per-receipt draw noise the
 * strategy runs measured (σ ≈ 2 pt on `lineF1`) so the paired test is reading
 * a config difference rather than a coin flip. A single-repeat run collapses
 * to "apply the metric to each score", identical to `pairScores`.
 */
export function meanPerReceipt(
	repeats: readonly { scores: readonly ReceiptScore[] }[],
	metric: MetricExtractor = receiptExactMetric,
): Map<string, number> {
	const sums = new Map<string, { total: number; count: number }>();
	for (const repeat of repeats) {
		for (const score of repeat.scores) {
			const acc = sums.get(score.receiptId) ?? { total: 0, count: 0 };
			acc.total += metric(score);
			acc.count += 1;
			sums.set(score.receiptId, acc);
		}
	}
	return new Map(
		[...sums].map(([id, { total, count }]) => [id, total / count]),
	);
}

/**
 * Pair two per-receipt mean maps by receipt id — the `meanPerReceipt`
 * counterpart to `pairScores`. Only receipts present on *both* sides are
 * comparable, same rule as `pairScores`.
 */
export function pairMeans(
	a: ReadonlyMap<string, number>,
	b: ReadonlyMap<string, number>,
): Pair[] {
	const pairs: Pair[] = [];
	for (const [receiptId, aValue] of a) {
		const bValue = b.get(receiptId);
		if (bValue === undefined) continue;
		pairs.push({ receiptId, a: aValue, b: bValue });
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
