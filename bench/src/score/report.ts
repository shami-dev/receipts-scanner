/**
 * Renders an aggregate into the Markdown that lands in `bench/results/` —
 * the one part of the bench that is committed to a public repo.
 *
 * PR #22's lesson, mechanized: gitignoring the corpus does not make writing
 * *about* it safe. Receipt ids are hashed (`r-7f3a`), only aggregates and
 * counts are printed, and `assertNoCorpusLeak` re-checks the finished string
 * against the corpus's own strings before it is written. A guard hit is
 * resolved by rewording the report, never by shrinking the forbidden set.
 */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Aggregate, Metrics } from "./aggregate";
import { LINE_FIELDS, RECEIPT_FIELDS } from "./fields";
import type { GoldEntry, ReceiptScore } from "./receipt";

/** Stable, non-reversible, and short enough to read in a table. Collisions across 39 receipts are ~0. */
export function anonymizeReceiptId(id: string): string {
	return `r-${createHash("sha256").update(id).digest("hex").slice(0, 4)}`;
}

export type ReportMeta = {
	/** The config being reported: `(adapter, model, prompt, prep, strategy)`. */
	configId: string;
	adapterVersion?: string;
	model?: string;
	/** Prompt hash, or "n/a" for a doc parser that takes no prompt. */
	prompt?: string;
	prep?: string;
	split: "dev" | "test";
	repeat?: number;
	/** Set when responses were replayed rather than re-requested — may mix model versions across days. */
	replayOf?: string;
	gitSha?: string;
	corpusHash?: string;
	/** How many times this config has touched `test`. Printed next to every test number so erosion is visible. */
	testTouchCount?: number;
	generatedAt?: string;
	notes?: string[];
};

export function pct(value: number | null | undefined): string {
	if (value === null || value === undefined) return "—";
	return `${(value * 100).toFixed(1)}%`;
}

export function num(value: number | null | undefined, digits = 0): string {
	if (value === null || value === undefined) return "—";
	return value.toFixed(digits);
}

export function money(value: number | null | undefined): string {
	return value === null || value === undefined ? "—" : `$${value.toFixed(4)}`;
}

export function table(header: string[], rows: string[][]): string {
	const separator = header.map(() => "---");
	return [header, separator, ...rows]
		.map((row) => `| ${row.join(" | ")} |`)
		.join("\n");
}

function headlineRows(metrics: Metrics): string[][] {
	return [
		["receipts", String(metrics.receipts)],
		["gold lines", String(metrics.goldLines)],
		["receiptExact", pct(metrics.receiptExactRate)],
		["lineF1", pct(metrics.lineF1)],
		["lineExact", pct(metrics.lineExactRate)],
		["droppedLineRate", pct(metrics.droppedLineRate)],
		["extraLineRate", pct(metrics.extraLineRate)],
		["totalPaidExact", pct(metrics.totalPaidExactRate)],
		["dateExact", pct(metrics.dateExactRate)],
		["storeMatch", pct(metrics.storeMatchRate)],
		["reconcilePassRate", pct(metrics.reconcilePassRate)],
		["hardFailureRate", pct(metrics.hardFailureRate)],
		["cost / receipt", money(metrics.costUsdPerReceipt)],
		[
			"latency p50 / p95 (ms)",
			`${num(metrics.latencyMsP50)} / ${num(metrics.latencyMsP95)}`,
		],
	];
}

function metaSection(meta: ReportMeta): string {
	const lines = [
		`- config: \`${meta.configId}\``,
		meta.model ? `- model: \`${meta.model}\`` : null,
		meta.adapterVersion
			? `- adapter version: \`${meta.adapterVersion}\``
			: null,
		meta.prompt ? `- prompt: \`${meta.prompt}\`` : null,
		meta.prep ? `- prep: \`${meta.prep}\`` : null,
		`- split: \`${meta.split}\`${meta.repeat ? ` x${meta.repeat}` : ""}`,
		meta.testTouchCount !== undefined
			? `- test-split touches by this config: **${meta.testTouchCount}**`
			: null,
		meta.gitSha ? `- git: \`${meta.gitSha}\`` : null,
		meta.corpusHash ? `- corpus: \`${meta.corpusHash}\`` : null,
		meta.generatedAt ? `- generated: ${meta.generatedAt}` : null,
	].filter((line): line is string => line !== null);

	if (meta.replayOf) {
		lines.push(
			`- **replay of \`${meta.replayOf}\`** — responses were re-scored, not re-requested, so this run may mix provider-side model versions across days.`,
		);
	}
	return lines.join("\n");
}

export function renderReport(
	scores: ReceiptScore[],
	summary: Aggregate,
	meta: ReportMeta,
): string {
	const sections: string[] = [];

	sections.push(`# Bench A — ${meta.configId}`);
	sections.push(metaSection(meta));

	sections.push("## Headline");
	sections.push(table(["metric", "value"], headlineRows(summary.overall)));

	sections.push("## Per stratum");
	sections.push(
		"A receipt carries several stratum tags and is counted under each, so these rows overlap and their receipt counts do not sum to the corpus size.",
	);
	sections.push(
		table(
			[
				"stratum",
				"receipts",
				"lines",
				"receiptExact",
				"lineF1",
				"lineExact",
				"dropped",
				"extra",
				"reconcile",
			],
			summary.byStratum.map(({ stratum, metrics }) => [
				stratum,
				String(metrics.receipts),
				String(metrics.goldLines),
				pct(metrics.receiptExactRate),
				pct(metrics.lineF1),
				pct(metrics.lineExactRate),
				pct(metrics.droppedLineRate),
				pct(metrics.extraLineRate),
				pct(metrics.reconcilePassRate),
			]),
		),
	);

	sections.push("## Per field");
	sections.push(
		"Line-field accuracy is conditional on the line being matched at all — read it next to `droppedLineRate`, or a config that drops what it cannot read will look accurate.",
	);
	const fieldRows = [...LINE_FIELDS, ...RECEIPT_FIELDS].map((field) => [
		field,
		summary.notAttempted.includes(field)
			? "not attempted"
			: pct(summary.overall.fieldAccuracy[field]),
	]);
	sections.push(table(["field", "accuracy"], fieldRows));
	if (summary.notAttempted.length > 0) {
		sections.push(
			`Fields this config cannot express: ${summary.notAttempted.map((f) => `\`${f}\``).join(", ")}. Its other numbers are therefore over a smaller field set.`,
		);
	}

	const oracle = summary.oracleAgreement;
	sections.push("## Oracles vs ground truth");
	sections.push(
		"Do the label-free reconciliation oracles catch the errors that matter? If they do, unlabelled receipts become scoreable and the app can surface only the receipts that fail a check.",
	);
	sections.push(
		table(
			["", "receiptExact", "not exact"],
			[
				[
					"reconcile ok",
					String(oracle.reconcileOkAndExact),
					String(oracle.reconcileOkAndNotExact),
				],
				[
					"reconcile fails",
					String(oracle.reconcileFailAndExact),
					String(oracle.reconcileFailAndNotExact),
				],
			],
		),
	);
	sections.push(
		`Flag precision ${pct(oracle.flagPrecision)}, flag recall ${pct(oracle.flagRecall)}, over ${oracle.receipts} scored receipt(s); ${oracle.hardFailures} hard failure(s) excluded.`,
	);

	sections.push("## Per receipt");
	sections.push(
		table(
			[
				"receipt",
				"lines",
				"matched",
				"dropped",
				"extra",
				"exact",
				"reconcile",
				"hard failure",
			],
			scores.map((score) => [
				anonymizeReceiptId(score.receiptId),
				String(score.goldLineCount),
				String(score.matchedLineCount),
				String(score.droppedLineCount),
				String(score.extraLineCount),
				score.receiptExact ? "yes" : "no",
				score.reconcile === null
					? "—"
					: score.reconcile.ok
						? "ok"
						: score.reconcile.failedOracles.join(", "),
				score.hardFailure ?? "—",
			]),
		),
	);

	sections.push("## Caveats");
	sections.push(
		[
			`- ${summary.overall.receipts} receipt(s) cannot resolve a small difference. A paired bootstrap separates clearly better from clearly worse; a two-point gap is not a result.`,
			"- The corpus is one household, one country, one phone. Conclusions generalize to these receipts, not to receipts.",
			"- Ids are hashed; no item text, address or capture date appears here by construction.",
			...(meta.notes ?? []).map((note) => `- ${note}`),
		].join("\n"),
	);

	return `${sections.join("\n\n")}\n`;
}

/** Ignore fragments too short to be identifying; they would collide with ordinary prose. */
const MIN_FORBIDDEN_LENGTH = 4;

/**
 * Every string from the corpus that must never reach a committed artifact:
 * item names, store names and addresses, and the real
 * `YYYY-MM-DD_store_NNN` ids (which are themselves a date+store pair).
 */
export function collectForbiddenStrings(golds: GoldEntry[]): string[] {
	const strings = new Set<string>();
	for (const gold of golds) {
		strings.add(gold.id);
		strings.add(gold.truth.store.name);
		strings.add(gold.truth.store.address);
		for (const item of gold.truth.items) {
			strings.add(item.rawName);
			if (item.rawNameFromTextLayer) strings.add(item.rawNameFromTextLayer);
		}
	}
	return [...strings]
		.map((value) => value.trim())
		.filter((value) => value.length >= MIN_FORBIDDEN_LENGTH);
}

export function findCorpusLeaks(
	markdown: string,
	forbidden: readonly string[],
): string[] {
	const haystack = markdown.toUpperCase();
	return forbidden.filter((value) => haystack.includes(value.toUpperCase()));
}

export function assertNoCorpusLeak(
	markdown: string,
	forbidden: readonly string[],
): void {
	const leaks = findCorpusLeaks(markdown, forbidden);
	if (leaks.length === 0) return;
	throw new Error(
		`report contains ${leaks.length} corpus string(s) that must not be committed (first: ${leaks.length} match(es), redacted). Reword the report — do not shrink the forbidden set.`,
	);
}

/** Writes a report only after it passes the leak guard, so a failing guard cannot leave a leaked file behind. */
export function writeReport(
	path: string,
	markdown: string,
	forbidden: readonly string[],
): void {
	assertNoCorpusLeak(markdown, forbidden);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, markdown, "utf-8");
}
