/**
 * Majority voting over several transcriptions of the same receipt, and the
 * disagreement count two transcriptions produce.
 *
 * Two problems, one solution each:
 *
 * 1. **Which lines are the same line?** Candidates drop lines, reorder them
 *    and read the same line at two different prices, exactly as they do
 *    against gold. So the clustering here is the scorer's own alignment
 *    (`score/assign.ts`, Hungarian over name similarity and net total),
 *    applied candidate-to-candidate instead of prediction-to-gold. Reusing
 *    it is what keeps the vote and the score from disagreeing about what
 *    counts as the same line — a hand-rolled matcher here would let a
 *    strategy look good under its own private definition of a line.
 *
 * 2. **What value wins a field?** Field-wise majority over the JSON of each
 *    value, with absence voting like any other value: two candidates that
 *    read no `ean` outvote one that read one. Ties go to the earliest
 *    candidate, which makes the vote deterministic and makes a run where no
 *    two candidates ever agree degrade to "the first answer" rather than to
 *    something no model actually returned.
 *
 * The vote is generic over the schema rather than a hand-listed set of
 * fields: `feat/app-adopt-winning-extractor` widens the canonical contract,
 * and a voter with a field list would silently stop voting on the new fields
 * instead of failing.
 */

import type { CanonicalLine, CanonicalReceipt } from "../schema";
import { canonicalReceiptSchema } from "../schema";
import { alignLines } from "../score/assign";
import type { DiscountConvention } from "../score/fields";

export type ClusterMember = { candidate: number; line: CanonicalLine };
export type LineCluster = { members: ClusterMember[] };

/** One candidate transcription; `candidate` is its index in the original call order. */
export type VoteCandidate = { candidate: number; receipt: CanonicalReceipt };

/**
 * Groups every candidate's lines into clusters of "the same physical line".
 * Candidate order is significant: the first candidate seeds the clusters and
 * each later candidate is aligned against the clusters so far, so a line only
 * some candidates saw forms its own cluster rather than being forced onto an
 * unrelated one.
 */
export function clusterLines(
	candidates: readonly VoteCandidate[],
	convention: DiscountConvention,
): LineCluster[] {
	const clusters: LineCluster[] = [];
	for (const { candidate, receipt } of candidates) {
		if (clusters.length === 0) {
			clusters.push(
				...receipt.items.map((line) => ({ members: [{ candidate, line }] })),
			);
			continue;
		}
		const representatives = clusters.map((cluster) => cluster.members[0].line);
		const alignment = alignLines(representatives, receipt.items, convention);
		for (const pair of alignment.matched) {
			clusters[pair.goldIndex].members.push({
				candidate,
				line: receipt.items[pair.predictedIndex],
			});
		}
		for (const index of alignment.extraPredicted) {
			clusters.push({ members: [{ candidate, line: receipt.items[index] }] });
		}
	}
	return clusters;
}

/** Not a value any JSON encoding can produce, so absence cannot collide with a real vote. */
const ABSENT = "<absent>";

function encode(value: unknown): string {
	return value === undefined ? ABSENT : JSON.stringify(value);
}

/**
 * Field-wise majority over a list of objects, in candidate order. A key
 * absent from an object votes for absence, and a key whose winning vote is
 * absence is left off the result entirely.
 */
export function majorityObject(
	objects: readonly Record<string, unknown>[],
): Record<string, unknown> {
	const keys = [...new Set(objects.flatMap((object) => Object.keys(object)))];
	const winner: Record<string, unknown> = {};
	for (const key of keys) {
		const tally = new Map<string, { count: number; first: number }>();
		objects.forEach((object, index) => {
			const encoded = encode(object[key]);
			const entry = tally.get(encoded);
			if (entry) entry.count += 1;
			else tally.set(encoded, { count: 1, first: index });
		});
		const [best] = [...tally.entries()].sort(
			([, a], [, b]) => b.count - a.count || a.first - b.first,
		);
		if (best[0] === ABSENT) continue;
		winner[key] = objects[best[1].first][key];
	}
	return winner;
}

/** True when every candidate contributed to this cluster and their lines are identical field for field. */
export function isUnanimous(
	cluster: LineCluster,
	candidateCount: number,
): boolean {
	if (cluster.members.length !== candidateCount) return false;
	const [first, ...rest] = cluster.members;
	const encoded = JSON.stringify(first.line);
	return rest.every((member) => JSON.stringify(member.line) === encoded);
}

export type VoteResult = {
	receipt: CanonicalReceipt | null;
	/** Why no receipt survived the vote — a majority that keeps no line is not a receipt. */
	reason?: string;
	lines: number;
	unanimousLines: number;
	/** How many candidates were eligible to vote; a hard failure cannot. */
	candidates: number;
};

/** A line needs this many candidates behind it to survive: a strict majority of those that voted. */
export function majorityThreshold(candidateCount: number): number {
	return Math.floor(candidateCount / 2) + 1;
}

/**
 * Votes `candidates` into one receipt. Receipt-level fields are voted field
 * by field; `items` is voted cluster by cluster, keeping only the lines a
 * majority of candidates saw.
 */
export function voteReceipt(
	candidates: readonly VoteCandidate[],
	convention: DiscountConvention,
): VoteResult {
	if (candidates.length === 0) {
		return {
			receipt: null,
			reason: "no candidate produced a receipt to vote on",
			lines: 0,
			unanimousLines: 0,
			candidates: 0,
		};
	}

	const clusters = clusterLines(candidates, convention);
	const threshold = majorityThreshold(candidates.length);
	const kept = clusters.filter(
		(cluster) => cluster.members.length >= threshold,
	);
	const unanimousLines = clusters.filter((cluster) =>
		isUnanimous(cluster, candidates.length),
	).length;

	const items = kept.map((cluster) =>
		majorityObject(
			cluster.members.map(
				(member) => member.line as unknown as Record<string, unknown>,
			),
		),
	);

	const receiptLevel = majorityObject(
		candidates.map(({ receipt }) => {
			const { items: _items, ...rest } = receipt;
			return rest as unknown as Record<string, unknown>;
		}),
	);

	const parsed = canonicalReceiptSchema.safeParse({ ...receiptLevel, items });
	if (!parsed.success) {
		const issues = parsed.error.issues
			.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
			.join("; ");
		return {
			receipt: null,
			reason: `the voted receipt is not schema-valid (${issues})`,
			lines: items.length,
			unanimousLines,
			candidates: candidates.length,
		};
	}

	return {
		receipt: parsed.data,
		lines: items.length,
		unanimousLines,
		candidates: candidates.length,
	};
}

/**
 * How many things two transcriptions of the same receipt disagree about: a
 * line only one of them has, a line they both have but read differently, plus
 * every receipt-level field whose values differ. Zero means arbitration has
 * nothing to arbitrate and a third call would be pure cost.
 */
export function countDisagreements(
	a: CanonicalReceipt,
	b: CanonicalReceipt,
	convention: DiscountConvention,
): number {
	const clusters = clusterLines(
		[
			{ candidate: 0, receipt: a },
			{ candidate: 1, receipt: b },
		],
		convention,
	);
	const lineDisagreements = clusters.filter(
		(cluster) => !isUnanimous(cluster, 2),
	).length;

	const { items: _aItems, ...aFields } = a;
	const { items: _bItems, ...bFields } = b;
	const keys = [...new Set([...Object.keys(aFields), ...Object.keys(bFields)])];
	const fieldDisagreements = keys.filter(
		(key) =>
			encode((aFields as Record<string, unknown>)[key]) !==
			encode((bFields as Record<string, unknown>)[key]),
	).length;

	return lineDisagreements + fieldDisagreements;
}
