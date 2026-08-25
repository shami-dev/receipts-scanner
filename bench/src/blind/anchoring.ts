/**
 * Turns the diff plus the human's verdicts into the numbers that gate
 * `feat/bench-adapters-frontier`.
 *
 * Four things get measured, and they are not the same thing:
 *
 * 1. **Agreement with gold, per pass.** No human needed. How often each
 *    blind pass reads a field the way gold records it.
 * 2. **The family delta.** Claude's agreement minus the non-Claude pass's,
 *    on `rawName`. Gold was transcribed by Claude, so any excess agreement
 *    is the *upper bound* on how much a Claude adapter is flattered — upper
 *    bound because part of that excess may simply be Claude reading receipts
 *    better, which is the thing the cross-vendor comparison is trying to
 *    measure in the first place.
 * 3. **The adjudicated gold error rate.** Of the disagreements a human ruled
 *    on, how often gold was the wrong one. This is a *floor*, not an
 *    estimate: a gold error both blind passes happen to reproduce produces
 *    no disagreement and so is invisible here. The report says so.
 * 4. **The handicap.** Adjudicated gold errors that a pass reproduced,
 *    over that pass's comparisons. This is the directly usable number: it is
 *    the share of a pass's `rawName` score that comes from agreeing with a
 *    label that is wrong, and it is what the cross-vendor table carries as
 *    an uncertainty band.
 */

import type { BlindField, ReceiptDiff } from "./diff";
import { HEADLINE_BLIND_FIELD } from "./fields";
import type { Verdict, Worksheet, WorksheetRow } from "./worksheet";

export type PassSummary = {
	pass: string;
	/** `rawName` only — the field the gate is about. */
	headlineCompared: number;
	headlineAgreed: number;
	headlineAgreementPoints: number;
	/** Every oracle-free field, `linePresence` excluded (it is a count of lines, not of field readings). */
	overallCompared: number;
	overallAgreed: number;
	overallAgreementPoints: number;
	/** Adjudicated `gold-wrong` rows on the headline field where this pass agreed with gold anyway. */
	reproducedGoldErrors: number;
	/** `reproducedGoldErrors` as a share of headline comparisons — the handicap, in percentage points. */
	handicapPoints: number;
	failedReceipts: string[];
};

export type VerdictCounts = Record<Exclude<Verdict, "">, number> & {
	unadjudicated: number;
};

/**
 * The two passes read the *same* lines, so the right test on the delta is a
 * paired one — McNemar's, over the lines where exactly one of them agreed
 * with gold. An unpaired difference-of-proportions test would ignore that
 * pairing and overstate the uncertainty. `z` uses the continuity-corrected
 * normal approximation; with a handful of discordant pairs it is indicative
 * only, which is why the raw counts are reported next to it.
 */
export type Discordance = {
	claudeOnlyAgrees: number;
	referenceOnlyAgrees: number;
	neitherAgrees: number;
	z: number | null;
};

/** One Claude pass measured against the single non-Claude reference pass. */
export type FamilyDelta = {
	pass: string;
	/** This pass's headline agreement minus the reference pass's, in percentage points. */
	deltaPoints: number;
	discordance: Discordance;
};

export type Anchoring = {
	receipts: number;
	passes: PassSummary[];
	referencePass: string | null;
	familyDeltas: FamilyDelta[];
	headlineVerdicts: VerdictCounts;
	/** `gold-wrong` headline rows over headline comparisons, in percentage points. */
	goldErrorFloorPoints: number | null;
};

function points(numerator: number, denominator: number): number {
	return denominator === 0 ? 0 : (numerator / denominator) * 100;
}

const SCORED_FIELDS_EXCLUDE: readonly BlindField[] = ["linePresence"];

export function summarizePass(
	pass: string,
	diffs: readonly ReceiptDiff[],
	worksheet: Worksheet,
): PassSummary {
	let headlineCompared = 0;
	let headlineAgreed = 0;
	let overallCompared = 0;
	let overallAgreed = 0;
	const failedReceipts: string[] = [];

	for (const diff of diffs) {
		if (diff.failedPasses.includes(pass)) failedReceipts.push(diff.receiptId);
		const tallies = diff.tallies[pass] ?? {};
		for (const [field, tally] of Object.entries(tallies)) {
			if (SCORED_FIELDS_EXCLUDE.includes(field as BlindField)) continue;
			overallCompared += tally.compared;
			overallAgreed += tally.agreed;
			if (field === HEADLINE_BLIND_FIELD) {
				headlineCompared += tally.compared;
				headlineAgreed += tally.agreed;
			}
		}
	}

	const reproducedGoldErrors = worksheet.rows.filter(
		(row) =>
			row.field === HEADLINE_BLIND_FIELD &&
			row.verdict === "gold-wrong" &&
			row.readings.some((reading) => reading.pass === pass && reading.agrees),
	).length;

	return {
		pass,
		headlineCompared,
		headlineAgreed,
		headlineAgreementPoints: points(headlineAgreed, headlineCompared),
		overallCompared,
		overallAgreed,
		overallAgreementPoints: points(overallAgreed, overallCompared),
		reproducedGoldErrors,
		handicapPoints: points(reproducedGoldErrors, headlineCompared),
		failedReceipts,
	};
}

export function discordanceOn(
	rows: readonly WorksheetRow[],
	claudePass: string,
	referencePass: string,
): Discordance {
	const agrees = (row: WorksheetRow, pass: string): boolean =>
		row.readings.some((reading) => reading.pass === pass && reading.agrees);

	let claudeOnlyAgrees = 0;
	let referenceOnlyAgrees = 0;
	let neitherAgrees = 0;
	for (const row of rows) {
		const c = agrees(row, claudePass);
		const r = agrees(row, referencePass);
		if (c && !r) claudeOnlyAgrees += 1;
		else if (r && !c) referenceOnlyAgrees += 1;
		else if (!c && !r) neitherAgrees += 1;
	}

	const discordant = claudeOnlyAgrees + referenceOnlyAgrees;
	const z =
		discordant === 0
			? null
			: (Math.abs(claudeOnlyAgrees - referenceOnlyAgrees) - 1) /
				Math.sqrt(discordant);

	return { claudeOnlyAgrees, referenceOnlyAgrees, neitherAgrees, z };
}

function countVerdicts(rows: readonly WorksheetRow[]): VerdictCounts {
	const counts: VerdictCounts = {
		"gold-wrong": 0,
		"gold-right": 0,
		"both-wrong": 0,
		equivalent: 0,
		unreadable: 0,
		unadjudicated: 0,
	};
	for (const row of rows) {
		if (row.verdict === "") counts.unadjudicated += 1;
		else counts[row.verdict] += 1;
	}
	return counts;
}

export function computeAnchoring(
	diffs: readonly ReceiptDiff[],
	worksheet: Worksheet,
	/**
	 * Which passes are Claude and which single pass is the non-Claude
	 * reference. More than one Claude pass is the expected case: gold's exact
	 * author is not recorded beyond "claude-opus", so both a pinned older
	 * Opus and the current floating one are run, and each gets its own delta.
	 */
	family?: { claudePasses: readonly string[]; reference: string },
): Anchoring {
	const passNames = [
		...new Set(diffs.flatMap((diff) => Object.keys(diff.tallies))),
	].sort();
	const passes = passNames.map((pass) => summarizePass(pass, diffs, worksheet));

	const headlineRows = worksheet.rows.filter(
		(row) => row.field === HEADLINE_BLIND_FIELD,
	);
	const reference = passes.find((p) => p.pass === family?.reference);

	const familyDeltas: FamilyDelta[] =
		family && reference
			? family.claudePasses
					.map((pass) => ({
						pass,
						summary: passes.find((p) => p.pass === pass),
					}))
					.filter(
						(entry): entry is { pass: string; summary: PassSummary } =>
							entry.summary !== undefined,
					)
					.map(({ pass, summary }) => ({
						pass,
						deltaPoints:
							summary.headlineAgreementPoints -
							reference.headlineAgreementPoints,
						discordance: discordanceOn(headlineRows, pass, family.reference),
					}))
			: [];

	const headlineVerdicts = countVerdicts(headlineRows);
	const headlineCompared = Math.max(
		...passes.map((p) => p.headlineCompared),
		0,
	);

	return {
		receipts: diffs.length,
		passes,
		referencePass: reference?.pass ?? null,
		familyDeltas,
		headlineVerdicts,
		goldErrorFloorPoints:
			headlineCompared === 0
				? null
				: points(headlineVerdicts["gold-wrong"], headlineCompared),
	};
}
