/**
 * Diffs the gold labels against one or more blind transcriptions of the same
 * receipt, over the oracle-free fields only.
 *
 * Two deliberate choices about *how* it compares:
 *
 * 1. It reuses the scorer's own `alignLines` and `compareLine` rather than a
 *    fresh string comparison. The number this produces is meant to be read
 *    next to a cross-vendor accuracy table and used as a handicap on it, so
 *    it has to be in the same units: a disagreement here is exactly "a
 *    difference the scorer would have counted as wrong". A stricter
 *    character-level diff would produce a scarier number that means nothing
 *    in that table.
 * 2. It reports disagreements, not errors. Which side is wrong is a question
 *    only a human looking at the image can answer — that is what the
 *    worksheet is for. Nothing here decides; it only finds the rows worth
 *    a human's time.
 */

import type { CanonicalLine, CanonicalReceipt } from "../schema";
import { alignLines } from "../score/assign";
import {
	compareLine,
	compareReceiptFields,
	type FieldVerdict,
	isScored,
	type LineField,
	type ReceiptField,
} from "../score/fields";
import { ORACLE_FREE_LINE_FIELDS, ORACLE_FREE_RECEIPT_FIELDS } from "./fields";

/** Gold is always `gross-and-discount`; both blind passes answer the same schema, so both are too. */
const CONVENTION = "gross-and-discount" as const;

export type BlindField = LineField | ReceiptField | "linePresence";

export type PassReceipt = {
	/** Short pass label used in the worksheet and the report — e.g. "claude", "openai". */
	pass: string;
	/** null when that pass hard-failed on this receipt; it then contributes no comparisons. */
	receipt: CanonicalReceipt | null;
};

export type PassReading = {
	pass: string;
	/** null when this pass produced no counterpart value at all (dropped line, hard failure). */
	value: string | null;
	agrees: boolean;
};

export type Locus =
	| { kind: "receipt" }
	| { kind: "line"; goldIndex: number; goldName: string }
	/** A line a blind pass read that gold has no counterpart for — a candidate *gold* omission. */
	| { kind: "extra-line"; pass: string; predictedIndex: number };

export type DisagreementRow = {
	receiptId: string;
	locus: Locus;
	field: BlindField;
	/** null for an extra-line row: gold has nothing there, which is the point. */
	gold: string | null;
	readings: PassReading[];
};

/** Per pass, per field: how many comparisons were attempted and how many agreed with gold. */
export type AgreementTally = { compared: number; agreed: number };

export type ReceiptDiff = {
	receiptId: string;
	rows: DisagreementRow[];
	tallies: Record<string, Partial<Record<BlindField, AgreementTally>>>;
	/** Passes that hard-failed on this receipt, and so were excluded rather than counted as disagreeing. */
	failedPasses: string[];
};

export function lineFieldValue(
	line: CanonicalLine,
	field: LineField,
): string | null {
	switch (field) {
		case "rawName":
			return line.rawName;
		case "unit":
			return line.unit;
		case "storeSection":
			return line.storeSection ?? null;
		case "storeProductCode":
			return line.storeProductCode ?? null;
		case "lineKind":
			return line.lineKind ?? null;
		default:
			return null;
	}
}

export function receiptFieldValue(
	receipt: CanonicalReceipt,
	field: ReceiptField,
): string | null {
	switch (field) {
		case "storeName":
			return receipt.store.name;
		case "storeAddress":
			return receipt.store.address;
		case "transactionDate":
			return receipt.transactionDate;
		default:
			return null;
	}
}

function tallyOf(
	tallies: Record<string, Partial<Record<BlindField, AgreementTally>>>,
	pass: string,
	field: BlindField,
): AgreementTally {
	let perPass = tallies[pass];
	if (!perPass) {
		perPass = {};
		tallies[pass] = perPass;
	}
	let tally = perPass[field];
	if (!tally) {
		tally = { compared: 0, agreed: 0 };
		perPass[field] = tally;
	}
	return tally;
}

function record(
	tallies: Record<string, Partial<Record<BlindField, AgreementTally>>>,
	pass: string,
	field: BlindField,
	verdict: FieldVerdict,
): boolean {
	if (!isScored(verdict)) return false;
	const tally = tallyOf(tallies, pass, field);
	tally.compared += 1;
	if (verdict === "correct") tally.agreed += 1;
	return verdict !== "correct";
}

export function diffReceipt(
	receiptId: string,
	gold: CanonicalReceipt,
	passes: readonly PassReceipt[],
): ReceiptDiff {
	const tallies: Record<
		string,
		Partial<Record<BlindField, AgreementTally>>
	> = {};
	const failedPasses = passes
		.filter(({ receipt }) => receipt === null)
		.map(({ pass }) => pass);
	const live = passes.filter(
		(p): p is { pass: string; receipt: CanonicalReceipt } => p.receipt !== null,
	);

	// Keyed so that one gold line's disagreement carries every pass's reading
	// on one row — the human adjudicates a locus once, not once per pass.
	const rowsByKey = new Map<string, DisagreementRow>();
	const rowFor = (
		locus: Locus,
		field: BlindField,
		goldValue: string | null,
	): DisagreementRow => {
		const key =
			locus.kind === "line"
				? `line:${locus.goldIndex}:${field}`
				: locus.kind === "receipt"
					? `receipt:${field}`
					: `extra:${locus.pass}:${locus.predictedIndex}:${field}`;
		let row = rowsByKey.get(key);
		if (!row) {
			row = { receiptId, locus, field, gold: goldValue, readings: [] };
			rowsByKey.set(key, row);
		}
		return row;
	};

	/** Per pass, the predicted line each gold line was aligned to — so an agreeing pass can be shown as what it actually read, not as an echo of gold. */
	const matchedByPass = new Map<string, Map<number, CanonicalLine>>();

	for (const { pass, receipt } of live) {
		const matched = new Map<number, CanonicalLine>();
		matchedByPass.set(pass, matched);
		const receiptVerdicts = compareReceiptFields(gold, receipt, {
			discountConvention: CONVENTION,
		});
		for (const field of ORACLE_FREE_RECEIPT_FIELDS) {
			const disagreed = record(tallies, pass, field, receiptVerdicts[field]);
			if (disagreed) {
				rowFor(
					{ kind: "receipt" },
					field,
					receiptFieldValue(gold, field),
				).readings.push({
					pass,
					value: receiptFieldValue(receipt, field),
					agrees: false,
				});
			}
		}

		const alignment = alignLines(gold.items, receipt.items, CONVENTION);
		for (const pair of alignment.matched) {
			const goldLine = gold.items[pair.goldIndex];
			const predictedLine = receipt.items[pair.predictedIndex];
			if (!goldLine || !predictedLine) continue;
			matched.set(pair.goldIndex, predictedLine);
			const verdicts = compareLine(goldLine, predictedLine, {
				discountConvention: CONVENTION,
			});
			const locus: Locus = {
				kind: "line",
				goldIndex: pair.goldIndex,
				goldName: goldLine.rawName,
			};
			for (const field of ORACLE_FREE_LINE_FIELDS) {
				const disagreed = record(tallies, pass, field, verdicts[field]);
				if (disagreed) {
					rowFor(locus, field, lineFieldValue(goldLine, field)).readings.push({
						pass,
						value: lineFieldValue(predictedLine, field),
						agrees: false,
					});
				}
			}
			tallyOf(tallies, pass, "linePresence").compared += 1;
			tallyOf(tallies, pass, "linePresence").agreed += 1;
		}

		for (const goldIndex of alignment.droppedGold) {
			const goldLine = gold.items[goldIndex];
			if (!goldLine) continue;
			tallyOf(tallies, pass, "linePresence").compared += 1;
			rowFor(
				{ kind: "line", goldIndex, goldName: goldLine.rawName },
				"linePresence",
				goldLine.rawName,
			).readings.push({ pass, value: null, agrees: false });
		}

		for (const predictedIndex of alignment.extraPredicted) {
			const extra = receipt.items[predictedIndex];
			if (!extra) continue;
			rowFor(
				{ kind: "extra-line", pass, predictedIndex },
				"linePresence",
				null,
			).readings.push({ pass, value: extra.rawName, agrees: false });
		}
	}

	// A row lists every pass, so the human can see at a glance whether the
	// blind passes agree with each other — two independent readings against
	// gold is much stronger evidence than one.
	for (const row of rowsByKey.values()) {
		for (const { pass, receipt } of live) {
			if (row.readings.some((r) => r.pass === pass)) continue;
			if (row.locus.kind === "extra-line") continue;
			if (row.locus.kind === "receipt") {
				row.readings.push({
					pass,
					value: receiptFieldValue(receipt, row.field as ReceiptField),
					agrees: true,
				});
				continue;
			}
			const matchedLine = matchedByPass.get(pass)?.get(row.locus.goldIndex);
			row.readings.push({
				pass,
				value:
					row.field === "linePresence"
						? (matchedLine?.rawName ?? null)
						: matchedLine
							? lineFieldValue(matchedLine, row.field as LineField)
							: null,
				agrees: matchedLine !== undefined,
			});
		}
		row.readings.sort((a, b) => a.pass.localeCompare(b.pass));
	}

	return {
		receiptId,
		rows: [...rowsByKey.values()],
		tallies,
		failedPasses,
	};
}
