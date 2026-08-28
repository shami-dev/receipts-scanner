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
import type {
	Aggregate,
	MetricSpread,
	Metrics,
	RepeatAggregate,
	RepeatMetricKey,
} from "./aggregate";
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
	/** How many repeats `scoreRun` actually scored and aggregated. `> 1` switches the headline to mean + spread. */
	repeatsScored?: number;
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

/**
 * A headline cell. With a repeat summary of `n > 1` it reads
 * `98.9% (mean of 3; spread 1.7 pp)` — the point value shown is the mean across
 * repeats, and the spread is `max − min`. **Not `±1.7`**: that notation implies
 * a symmetric interval or a standard error, and this is neither. `pp`
 * (percentage points) is the unit for a rate spread; a `$`/plain spread for the
 * cost and latency rows.
 */
function headlineCell(
	render: (v: number | null | undefined) => string,
	pointValue: number | null | undefined,
	spread: MetricSpread | undefined,
	spreadUnit: "pp" | "money" | "plain",
): string {
	if (!spread || spread.n <= 1) return render(pointValue);
	const s = spread.spread ?? 0;
	const spreadText =
		spreadUnit === "pp"
			? `${(s * 100).toFixed(1)} pp`
			: spreadUnit === "money"
				? `$${s.toFixed(4)}`
				: num(s);
	return `${render(spread.mean)} (mean of ${spread.n}; spread ${spreadText})`;
}

function headlineRows(
	metrics: Metrics,
	repeatSummary?: RepeatAggregate,
): string[][] {
	const by = repeatSummary?.byMetric;
	const rate = (key: RepeatMetricKey, value: number | null): string =>
		headlineCell(pct, value, by?.[key], "pp");
	return [
		["receipts", String(metrics.receipts)],
		["gold lines", String(metrics.goldLines)],
		["receiptExact", rate("receiptExactRate", metrics.receiptExactRate)],
		["lineF1", rate("lineF1", metrics.lineF1)],
		["lineExact", rate("lineExactRate", metrics.lineExactRate)],
		["droppedLineRate", rate("droppedLineRate", metrics.droppedLineRate)],
		["extraLineRate", rate("extraLineRate", metrics.extraLineRate)],
		["totalPaidExact", rate("totalPaidExactRate", metrics.totalPaidExactRate)],
		["dateExact", rate("dateExactRate", metrics.dateExactRate)],
		["storeMatch", rate("storeMatchRate", metrics.storeMatchRate)],
		["reconcilePassRate", rate("reconcilePassRate", metrics.reconcilePassRate)],
		["hardFailureRate", rate("hardFailureRate", metrics.hardFailureRate)],
		[
			"cost / receipt",
			headlineCell(
				money,
				metrics.costUsdPerReceipt,
				by?.costUsdPerReceipt,
				"money",
			),
		],
		[
			"latency p50 / p95 (ms)",
			`${headlineCell(num, metrics.latencyMsP50, by?.latencyMsP50, "plain")} / ${headlineCell(num, metrics.latencyMsP95, by?.latencyMsP95, "plain")}`,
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
			? `- test-split touches by this config: **${meta.testTouchCount}**${
					meta.repeatsScored && meta.repeatsScored > 1
						? ` (${meta.repeatsScored} repeats)`
						: ""
				}`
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
	repeatSummary?: RepeatAggregate,
): string {
	const sections: string[] = [];
	const multiRepeat = repeatSummary !== undefined && repeatSummary.n > 1;

	sections.push(`# Bench A — ${meta.configId}`);
	sections.push(metaSection(meta));

	sections.push("## Headline");
	sections.push(
		table(["metric", "value"], headlineRows(summary.overall, repeatSummary)),
	);
	if (multiRepeat) {
		sections.push(
			[
				`This run was scored as **${repeatSummary.n} independent repeats**. Each headline metric above shows the unweighted mean across them, then the spread; every other section reflects repeat 0 only.`,
				"- **n** is the number of repeats, never a receipt count.",
				"- **mean** is the unweighted arithmetic mean of the per-repeat values. Each repeat is scored to completion first, so a rate is macro-averaged *across* repeats — deliberately not pooled over every line from every repeat.",
				"- **spread** is `max − min` across repeats. It is a range, not a standard deviation and not a confidence interval; nothing converts it to σ, a standard error, or a CI.",
			].join("\n"),
		);
	}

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
	sections.push(
		'`transactionDate` is scored at whatever precision this config can return; `transactionDay` is the date half, compared the same way for every config. The gap between the two rows is time-of-day error alone — a wrong clock time on the right day. Where an adapter declares `dateGranularity: "day"` the two rows are necessarily identical and the second is not a second reading.',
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
