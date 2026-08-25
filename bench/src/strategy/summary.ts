/**
 * Turns a run's per-receipt `StrategyRecord`s into the handful of sentences
 * that answer "was this strategy worth it?" — printed by `bench run` when a
 * run finishes and written into the report's notes.
 *
 * Δ accuracy is already the report's job: the gold-scored metrics next to a
 * `single` run's, paired by `bench compare`. What only these records can say
 * is the other half of the plan's question — **how often the strategy fired,
 * how often it changed the answer, and how many calls it billed to do it** —
 * plus, for `reconcile-repair`, whether the oracles it optimizes actually
 * ended up satisfied.
 *
 * Every sentence here is structural (counts, rates, roles). No field value,
 * line name or receipt id passes through, which is what lets these notes go
 * into a committed report without leaning on the leak guard to catch them.
 */

import type { StrategyRecord } from "./types";

export type StrategySummary = {
	receipts: number;
	fired: number;
	changed: number;
	calls: number;
	/** Calls beyond the one an ordinary single-call run would have made per receipt. */
	extraCalls: number;
	callsPerReceipt: number;
};

export function summarizeStrategyRecords(
	records: readonly StrategyRecord[],
): StrategySummary {
	const calls = records.reduce((sum, record) => sum + record.calls.length, 0);
	return {
		receipts: records.length,
		fired: records.filter((record) => record.fired).length,
		changed: records.filter((record) => record.changed).length,
		calls,
		extraCalls: calls - records.length,
		callsPerReceipt: records.length === 0 ? 0 : calls / records.length,
	};
}

function pct(part: number, whole: number): string {
	return whole === 0 ? "—" : `${((part / whole) * 100).toFixed(0)}%`;
}

function repairNotes(records: readonly StrategyRecord[]): string[] {
	const withOracles = records.filter(
		(record) => record.reconcileFailures !== undefined,
	);
	if (withOracles.length === 0) return [];
	const before = withOracles.reduce(
		(sum, record) => sum + (record.reconcileFailures?.before ?? 0),
		0,
	);
	const after = withOracles.reduce(
		(sum, record) => sum + (record.reconcileFailures?.after ?? 0),
		0,
	);
	const cleared = withOracles.filter(
		(record) =>
			(record.reconcileFailures?.before ?? 0) > 0 &&
			record.reconcileFailures?.after === 0,
	).length;
	const failing = withOracles.filter(
		(record) => (record.reconcileFailures?.before ?? 0) > 0,
	).length;
	return [
		`oracle failures across the run: ${before} before repair, ${after} after; ${cleared}/${failing} receipt(s) that failed a check ended up passing all of them.`,
		"**A repaired receipt that passes its oracles is not a correct receipt.** The oracles check the transcription against itself, and a model can satisfy the total check by inventing a line as easily as by finding the one it missed. Read `reconcilePassRate` here as the thing the strategy optimizes, and the gold-scored metrics — `lineF1`, `droppedLineRate`, `extraLineRate` — as whether that optimization found anything real.",
	];
}

function voteNotes(records: readonly StrategyRecord[]): string[] {
	const withVotes = records.filter((record) => record.votes !== undefined);
	if (withVotes.length === 0) return [];
	const lines = withVotes.reduce(
		(sum, record) => sum + (record.votes?.lines ?? 0),
		0,
	);
	const unanimous = withVotes.reduce(
		(sum, record) => sum + (record.votes?.unanimousLines ?? 0),
		0,
	);
	const shortHanded = withVotes.filter(
		(record) => (record.votes?.candidates ?? 0) < record.calls.length,
	).length;
	const notes = [
		`${unanimous}/${lines} kept line(s) were unanimous across the voting calls (${pct(unanimous, lines)}). A high unanimity rate means the extra calls bought little; on this corpus \`gpt-4o\` is nowhere near unanimous with itself even at \`temperature: 0\` — see \`bench/README.md\`.`,
	];
	if (shortHanded > 0) {
		notes.push(
			`${shortHanded} receipt(s) had fewer candidates than calls: a hard failure cannot vote, so those receipts were decided by a smaller majority at the full price.`,
		);
	}
	return notes;
}

function arbitrateNotes(records: readonly StrategyRecord[]): string[] {
	const withCounts = records.filter(
		(record) => record.disagreements !== undefined,
	);
	if (withCounts.length === 0) return [];
	const disputed = withCounts.filter(
		(record) => (record.disagreements ?? 0) > 0,
	);
	const total = disputed.reduce(
		(sum, record) => sum + (record.disagreements ?? 0),
		0,
	);
	return [
		`the two configs disagreed on ${disputed.length}/${withCounts.length} receipt(s) (${pct(disputed.length, withCounts.length)}), ${total} disagreement(s) in total; only those receipts paid for a third call.`,
	];
}

/** The notes block for one strategy run, ready to hand to `ReportMeta.notes`. */
export function strategyNotes(
	label: string,
	records: readonly StrategyRecord[],
): string[] {
	if (records.length === 0) return [];
	const summary = summarizeStrategyRecords(records);
	const notes = [
		`strategy \`${label}\`: fired on ${summary.fired}/${summary.receipts} receipt(s) and changed the scored answer on ${summary.changed}; ${summary.calls} provider call(s) in total, ${summary.callsPerReceipt.toFixed(2)} per receipt (${summary.extraCalls} beyond what a single-call run would have made).`,
	];
	notes.push(...repairNotes(records));
	notes.push(...voteNotes(records));
	notes.push(...arbitrateNotes(records));
	return notes;
}
