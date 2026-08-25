/**
 * The adjudication worksheet: the one place a human's eyes are actually
 * required.
 *
 * `diff.ts` finds every place gold and a blind pass disagree; only a person
 * looking at the receipt can say which side is right. The worksheet is
 * written as JSON (the file you edit, and the file the report reads back)
 * alongside a Markdown rendering of the same rows (the file you read next to
 * the images). Regenerating it merges verdicts already recorded, so a
 * half-finished worksheet survives a re-run — which matters, because
 * adjudicating ~90 line names is not one sitting.
 */

import { readFileSync, writeFileSync } from "node:fs";
import type { DisagreementRow, ReceiptDiff } from "./diff";

export const WORKSHEET_VERSION = 1;

/**
 * `equivalent` exists because not every disagreement is an error: gold
 * records a store's address and a pass records the same address punctuated
 * differently. `unreadable` exists because the honest answer on a faded
 * thermal line is sometimes that the image does not settle it — those rows
 * are excluded from the rate and reported as a separate count, rather than
 * being silently resolved in gold's favour.
 */
export const VERDICTS = [
	"",
	"gold-wrong",
	"gold-right",
	"both-wrong",
	"equivalent",
	"unreadable",
] as const;
export type Verdict = (typeof VERDICTS)[number];

export type WorksheetRow = DisagreementRow & {
	/** Stable across regeneration — this is what carries a verdict forward. */
	id: string;
	verdict: Verdict;
	note?: string;
};

export type Worksheet = {
	version: number;
	generatedAt: string;
	/** Which run produced each blind pass, so a verdict can be traced to the artifacts it judged. */
	runs: Record<string, string>;
	/** receiptId -> corpus filename, so the Markdown can name the image to open. */
	sources: Record<string, string>;
	rows: WorksheetRow[];
};

export function rowId(row: DisagreementRow): string {
	const locus =
		row.locus.kind === "line"
			? `line${row.locus.goldIndex}`
			: row.locus.kind === "receipt"
				? "receipt"
				: `extra-${row.locus.pass}-${row.locus.predictedIndex}`;
	return `${row.receiptId}::${locus}::${row.field}`;
}

export function buildWorksheet(
	diffs: readonly ReceiptDiff[],
	runs: Record<string, string>,
	sources: Record<string, string> = {},
	previous?: Worksheet,
): Worksheet {
	const carried = new Map(
		(previous?.rows ?? []).map((row) => [row.id, row] as const),
	);
	const rows = diffs.flatMap((diff) =>
		diff.rows.map((row): WorksheetRow => {
			const id = rowId(row);
			const before = carried.get(id);
			return {
				...row,
				id,
				verdict: before?.verdict ?? "",
				...(before?.note ? { note: before.note } : {}),
			};
		}),
	);
	return {
		version: WORKSHEET_VERSION,
		generatedAt: new Date().toISOString(),
		runs,
		sources,
		rows,
	};
}

export function readWorksheet(path: string): Worksheet {
	const parsed = JSON.parse(readFileSync(path, "utf-8")) as Worksheet;
	if (parsed.version !== WORKSHEET_VERSION) {
		throw new Error(
			`worksheet at ${path} is version ${parsed.version}, expected ${WORKSHEET_VERSION}`,
		);
	}
	const unknown = parsed.rows.filter(
		(row) => !(VERDICTS as readonly string[]).includes(row.verdict),
	);
	if (unknown.length > 0) {
		throw new Error(
			`worksheet has ${unknown.length} row(s) with a verdict outside ${VERDICTS.filter(Boolean).join(" | ")} — first: "${unknown[0]?.verdict}" on ${unknown[0]?.id}`,
		);
	}
	return parsed;
}

export function writeWorksheet(path: string, worksheet: Worksheet): void {
	writeFileSync(path, `${JSON.stringify(worksheet, null, 2)}\n`);
}

function cell(value: string | null): string {
	if (value === null) return "_(none)_";
	return `\`${value.replaceAll("|", "\\|")}\``;
}

function locusLabel(row: WorksheetRow): string {
	switch (row.locus.kind) {
		case "receipt":
			return "receipt";
		case "line":
			return `line ${row.locus.goldIndex + 1} (${row.locus.goldName})`;
		case "extra-line":
			return `extra line read by ${row.locus.pass} only`;
	}
}

/**
 * The human-facing rendering. Not parsed back — verdicts go in the JSON —
 * so it is free to be readable rather than machine-friendly.
 */
export function renderWorksheet(worksheet: Worksheet): string {
	const passes = [
		...new Set(worksheet.rows.flatMap((r) => r.readings.map((x) => x.pass))),
	].sort();
	const lines: string[] = [
		"# Blind transcription worksheet",
		"",
		`Generated ${worksheet.generatedAt}. ${worksheet.rows.length} disagreement(s) to adjudicate.`,
		"",
		"Open each receipt image in `bench/corpus/` and decide who is right. Record verdicts in",
		"`worksheet.json` (same directory), not in this file:",
		"",
		"- `gold-wrong` — a blind pass read it correctly and the gold label is wrong.",
		"- `gold-right` — gold matches the receipt; the blind pass misread it.",
		"- `both-wrong` — neither matches what is printed.",
		"- `equivalent` — a cosmetic difference; neither is wrong.",
		"- `unreadable` — the image does not settle it.",
		"",
	];

	const byReceipt = new Map<string, WorksheetRow[]>();
	for (const row of worksheet.rows) {
		const list = byReceipt.get(row.receiptId) ?? [];
		list.push(row);
		byReceipt.set(row.receiptId, list);
	}

	for (const [receiptId, rows] of [...byReceipt].sort()) {
		const file = worksheet.sources?.[receiptId];
		lines.push(`## ${receiptId}`, "");
		if (file) lines.push(`Image: \`bench/corpus/${file}\``, "");
		lines.push(`| where | field | gold | ${passes.join(" | ")} | verdict |`);
		lines.push(`|---|---|---|${passes.map(() => "---|").join("")}---|`);
		for (const row of rows) {
			const readings = passes.map((pass) => {
				const reading = row.readings.find((r) => r.pass === pass);
				if (!reading) return "_(no pass)_";
				return `${cell(reading.value)}${reading.agrees ? " ✓" : ""}`;
			});
			lines.push(
				`| ${locusLabel(row)} | ${row.field} | ${cell(row.gold)} | ${readings.join(" | ")} | ${row.verdict || "_unset_"} |`,
			);
		}
		lines.push("");
	}

	return `${lines.join("\n")}\n`;
}
