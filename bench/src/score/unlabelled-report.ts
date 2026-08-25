/**
 * Renders an `UnlabelledAggregate` into the Markdown that lands in
 * `bench/results/` — deliberately much thinner than `renderReport`: there is
 * no gold to compare against, so no lineF1, no field accuracy, and no per-
 * receipt table (an unlabelled receipt's id is a real filename stem with no
 * anonymizing hash step to hide it behind other than the same one the
 * labelled report uses, applied here too).
 */

import { money, num, pct, table } from "./report";
import type { UnlabelledAggregate, UnlabelledMetrics } from "./unlabelled";

export type UnlabelledReportMeta = {
	configId: string;
	adapterVersion?: string;
	model?: string;
	prompt?: string;
	prep?: string;
	corpusHash?: string;
	gitSha?: string;
	generatedAt?: string;
	notes?: string[];
};

function headlineRows(metrics: UnlabelledMetrics): string[][] {
	return [
		["receipts", String(metrics.receipts)],
		["reconcilePassRate", pct(metrics.reconcilePassRate)],
		["hardFailureRate", pct(metrics.hardFailureRate)],
		["predicted lines / receipt", num(metrics.predictedLinesPerReceipt, 1)],
		["cost / receipt", money(metrics.costUsdPerReceipt)],
		[
			"latency p50 / p95 (ms)",
			`${num(metrics.latencyMsP50)} / ${num(metrics.latencyMsP95)}`,
		],
	];
}

function metaSection(meta: UnlabelledReportMeta): string {
	return [
		`- config: \`${meta.configId}\``,
		meta.model ? `- model: \`${meta.model}\`` : null,
		meta.adapterVersion
			? `- adapter version: \`${meta.adapterVersion}\``
			: null,
		meta.prompt ? `- prompt: \`${meta.prompt}\`` : null,
		meta.prep ? `- prep: \`${meta.prep}\`` : null,
		meta.corpusHash
			? `- unlabelled corpus snapshot: \`${meta.corpusHash}\``
			: null,
		meta.gitSha ? `- git: \`${meta.gitSha}\`` : null,
		meta.generatedAt ? `- generated: ${meta.generatedAt}` : null,
	]
		.filter((line): line is string => line !== null)
		.join("\n");
}

export function renderUnlabelledReport(
	summary: UnlabelledAggregate,
	meta: UnlabelledReportMeta,
): string {
	const sections: string[] = [];

	sections.push(`# Bench A (unlabelled) — ${meta.configId}`);
	sections.push(metaSection(meta));
	sections.push(
		"No gold file backs any of these receipts — every number here comes from the label-free reconciliation oracles alone, calibrated against the labelled corpus's `results/*.md` oracle-agreement section. Treat `reconcilePassRate` here as an *estimate* of accuracy, not accuracy itself.",
	);

	sections.push("## Headline");
	sections.push(table(["metric", "value"], headlineRows(summary.overall)));

	sections.push("## Per input class");
	sections.push(
		"Grouped by `InputClass` (computed from the input's own pixels/text layer), not by gold strata — an unlabelled receipt has no strata to group by.",
	);
	sections.push(
		table(
			[
				"class",
				"receipts",
				"reconcilePassRate",
				"hardFailureRate",
				"cost/receipt",
			],
			summary.byInputClass.map(({ inputClass, metrics }) => [
				inputClass,
				String(metrics.receipts),
				pct(metrics.reconcilePassRate),
				pct(metrics.hardFailureRate),
				money(metrics.costUsdPerReceipt),
			]),
		),
	);

	sections.push("## Caveats");
	sections.push(
		[
			"- `reconcilePassRate` is a proxy, not ground truth — a receipt can pass every oracle and still misread `rawName`, the date, or the store, none of which the oracles check.",
			"- This corpus is unbounded and ungrouped by capture strata; a large `receipts` count buys precision on the oracle proxy, not on the field-level accuracy the labelled corpus still measures.",
			...(meta.notes ?? []).map((note) => `- ${note}`),
		].join("\n"),
	);

	return `${sections.join("\n\n")}\n`;
}
