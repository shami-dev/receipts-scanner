/**
 * Renders a head-to-head `PairedComparison` into the Markdown that lands in
 * `bench/results/` — same anonymization contract as `report.ts`: receipt ids
 * are hashed, and `writeReport`'s leak guard runs before anything is
 * committed.
 */

import type { PairedComparison } from "./compare";
import { anonymizeReceiptId } from "./report";

export type ComparisonMeta = {
	configA: string;
	configB: string;
	metric: string;
	split: "dev" | "test";
	generatedAt?: string;
	notes?: string[];
};

function pct(value: number): string {
	return `${(value * 100).toFixed(1)}%`;
}

function signed(value: number): string {
	const pctValue = value * 100;
	return `${pctValue >= 0 ? "+" : ""}${pctValue.toFixed(1)} pt`;
}

export function renderComparisonReport(
	comparison: PairedComparison,
	pairs: readonly { receiptId: string; a: number; b: number }[],
	meta: ComparisonMeta,
): string {
	const sections: string[] = [];

	sections.push(`# Bench A head-to-head — ${meta.configA} vs ${meta.configB}`);
	sections.push(
		[
			`- A: \`${meta.configA}\``,
			`- B: \`${meta.configB}\``,
			`- metric: \`${meta.metric}\``,
			`- split: \`${meta.split}\``,
			`- paired receipts: **${comparison.n}**`,
			`- bootstrap: ${comparison.iterations} resamples, seed ${comparison.seed} (deterministic — rerunning this comparison reproduces this file exactly)`,
			meta.generatedAt ? `- generated: ${meta.generatedAt}` : null,
		]
			.filter((line): line is string => line !== null)
			.join("\n"),
	);

	sections.push("## Result");
	const [lo, hi] = comparison.ci95;
	const ciExcludesZero = lo > 0 || hi < 0;
	sections.push(
		[
			`| | A | B | B − A |`,
			`| --- | --- | --- | --- |`,
			`| mean | ${pct(comparison.meanA)} | ${pct(comparison.meanB)} | ${signed(comparison.meanDiff)} |`,
		].join("\n"),
	);
	sections.push(
		`95% bootstrap CI on the paired difference: **[${signed(lo)}, ${signed(hi)}]**.`,
	);
	sections.push(
		ciExcludesZero
			? `The interval excludes zero — this is a comparison the corpus can resolve, not just a leaderboard entry.`
			: `The interval straddles zero — at n = ${comparison.n} this corpus **cannot** resolve which config is better. Do not headline this as a win for either side.`,
	);
	sections.push(
		`Win/loss/tie (B vs A, per receipt): **${comparison.wins}** / **${comparison.losses}** / **${comparison.ties}**.`,
	);

	sections.push("## Per receipt");
	sections.push(
		[
			"| receipt | A | B | Δ |",
			"| --- | --- | --- | --- |",
			...pairs.map(
				(pair) =>
					`| ${anonymizeReceiptId(pair.receiptId)} | ${pair.a} | ${pair.b} | ${pair.b - pair.a >= 0 ? "+" : ""}${pair.b - pair.a} |`,
			),
		].join("\n"),
	);

	sections.push("## Caveats");
	sections.push(
		[
			"- Only receipts both configs scored are paired; a receipt one side skipped is excluded from both, not counted as a loss.",
			"- A paired bootstrap at n < ~20 separates clearly-better from clearly-worse; it does not resolve a small gap. See the interval above before reading the mean as a ranking.",
			"- Ids are hashed; no item text, address or capture date appears here by construction.",
			...(meta.notes ?? []).map((note) => `- ${note}`),
		].join("\n"),
	);

	return `${sections.join("\n\n")}\n`;
}
