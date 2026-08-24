/**
 * Line alignment: predicted lines are not index-aligned to gold. Models
 * drop lines, split one line into two, merge two into one and reorder. So
 * the scorer solves an assignment problem over a (gold x predicted) cost
 * matrix built from name similarity and net-total agreement.
 *
 * It has to be a true assignment rather than a greedy per-name lookup: the
 * corpus contains genuinely indistinct duplicate lines (one receipt prints
 * the same category label twice at different prices), and greedy matching
 * would pair both gold lines to whichever prediction it saw first,
 * inventing a dropped line and a hallucinated one out of a correct
 * extraction.
 *
 * Unmatched gold line = dropped. Unmatched predicted line = hallucinated,
 * or the second half of a split.
 */

import type { CanonicalLine } from "../schema";
import { type DiscountConvention, netTotalCents } from "./fields";
import { nameSimilarity } from "./normalize";

export type LinePair = {
	goldIndex: number;
	predictedIndex: number;
	similarity: number;
};

export type Alignment = {
	matched: LinePair[];
	/** Gold indices with no prediction assigned to them. */
	droppedGold: number[];
	/** Predicted indices with no gold line assigned to them. */
	extraPredicted: number[];
};

/** Name dominates: two different products at the same price are still two products. */
const NAME_WEIGHT = 0.65;
const MONEY_WEIGHT = 0.35;

/**
 * Below this, a pair is not the same line at all, and both sides are better
 * reported as a drop plus a hallucination than as a match with every field
 * wrong. Calibrated so a matching name with a wrong price (0.65) and a
 * matching price with a partially misread name still pair up, while
 * unrelated lines do not.
 */
export const MATCH_THRESHOLD = 0.5;

/** Cents of difference at which money similarity is exhausted, floored so small prices aren't hypersensitive. */
const MONEY_SCALE_FLOOR_CENTS = 100;

function moneySimilarity(goldCents: number, predictedCents: number): number {
	const diff = Math.abs(goldCents - predictedCents);
	if (diff === 0) return 1;
	const scale = Math.max(
		Math.abs(goldCents),
		Math.abs(predictedCents),
		MONEY_SCALE_FLOOR_CENTS,
	);
	return Math.max(0, 1 - diff / scale);
}

export function pairSimilarity(
	gold: CanonicalLine,
	predicted: CanonicalLine,
	convention: DiscountConvention,
): number {
	const name = nameSimilarity(gold.rawName, predicted.rawName);
	const money = moneySimilarity(
		netTotalCents(gold, "gross-and-discount"),
		netTotalCents(predicted, convention),
	);
	return NAME_WEIGHT * name + MONEY_WEIGHT * money;
}

const INF = Number.POSITIVE_INFINITY;

/**
 * Hungarian algorithm (Jonker-Volgenant shortest-augmenting-path form),
 * minimising total cost over a rectangular matrix with rows <= columns.
 * Returns, for each row, the column assigned to it, or -1. Cubic in the
 * number of lines, and a receipt has at most 30 — which is why this is a
 * page of local code rather than a dependency.
 */
function hungarian(cost: number[][]): number[] {
	const rows = cost.length;
	const cols = rows > 0 ? cost[0].length : 0;
	if (rows === 0 || cols === 0) return new Array<number>(rows).fill(-1);

	// 1-indexed working arrays; index 0 is the algorithm's sentinel row/column.
	const u = new Array<number>(rows + 1).fill(0);
	const v = new Array<number>(cols + 1).fill(0);
	const rowOfCol = new Array<number>(cols + 1).fill(0);
	const way = new Array<number>(cols + 1).fill(0);

	for (let row = 1; row <= rows; row++) {
		rowOfCol[0] = row;
		let col0 = 0;
		const minValue = new Array<number>(cols + 1).fill(INF);
		const used = new Array<boolean>(cols + 1).fill(false);

		do {
			used[col0] = true;
			const currentRow = rowOfCol[col0];
			let delta = INF;
			let nextCol = 0;

			for (let col = 1; col <= cols; col++) {
				if (used[col]) continue;
				const reduced = cost[currentRow - 1][col - 1] - u[currentRow] - v[col];
				if (reduced < minValue[col]) {
					minValue[col] = reduced;
					way[col] = col0;
				}
				if (minValue[col] < delta) {
					delta = minValue[col];
					nextCol = col;
				}
			}

			for (let col = 0; col <= cols; col++) {
				if (used[col]) {
					u[rowOfCol[col]] += delta;
					v[col] -= delta;
				} else {
					minValue[col] -= delta;
				}
			}
			col0 = nextCol;
		} while (rowOfCol[col0] !== 0);

		do {
			const previous = way[col0];
			rowOfCol[col0] = rowOfCol[previous];
			col0 = previous;
		} while (col0 !== 0);
	}

	const assignment = new Array<number>(rows).fill(-1);
	for (let col = 1; col <= cols; col++) {
		const row = rowOfCol[col];
		if (row !== 0) assignment[row - 1] = col - 1;
	}
	return assignment;
}

export function alignLines(
	gold: CanonicalLine[],
	predicted: CanonicalLine[],
	convention: DiscountConvention,
): Alignment {
	const similarity = gold.map((goldLine) =>
		predicted.map((predictedLine) =>
			pairSimilarity(goldLine, predictedLine, convention),
		),
	);

	// hungarian() requires rows <= cols, so transpose when predictions are
	// fewer than gold lines — the dropped-line case, i.e. the common one.
	const transposed = gold.length > predicted.length;
	const cost = transposed
		? predicted.map((_, p) => gold.map((__, g) => 1 - similarity[g][p]))
		: similarity.map((row) => row.map((s) => 1 - s));

	const assignment = hungarian(cost);

	const matched: LinePair[] = [];
	const matchedGold = new Set<number>();
	const matchedPredicted = new Set<number>();

	assignment.forEach((assigned, index) => {
		if (assigned < 0) return;
		const goldIndex = transposed ? assigned : index;
		const predictedIndex = transposed ? index : assigned;
		const score = similarity[goldIndex][predictedIndex];
		if (score < MATCH_THRESHOLD) return;
		matched.push({ goldIndex, predictedIndex, similarity: score });
		matchedGold.add(goldIndex);
		matchedPredicted.add(predictedIndex);
	});

	matched.sort((a, b) => a.goldIndex - b.goldIndex);

	return {
		matched,
		droppedGold: gold.map((_, i) => i).filter((i) => !matchedGold.has(i)),
		extraPredicted: predicted
			.map((_, i) => i)
			.filter((i) => !matchedPredicted.has(i)),
	};
}
