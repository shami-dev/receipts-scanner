/**
 * Renders `bench/results/anchoring.md` — a committed, aggregate-only report.
 *
 * The worksheet holds real product names, store names and receipt ids; this
 * file holds counts and rates and nothing else, and goes out through the
 * same `writeReport` leak guard every other committed bench result uses. If
 * a future edit wants to quote an example disagreement here, the guard will
 * refuse it — that is the guard working, not a bug to route around.
 */

import type { Anchoring } from "./anchoring";
import { HEADLINE_BLIND_FIELD } from "./fields";

export type AnchoringMeta = {
	/** Every Claude pass run, in report order. More than one is expected — see `computeAnchoring`. */
	claudePasses: readonly string[];
	referencePass: string;
	models: Record<string, string>;
	runIds: Record<string, string>;
	promptFile: string;
	promptHash: string;
	prep: string;
	split: string;
	/** null when the working tree isn't a git checkout — `currentGitSha()`'s shape. */
	gitSha?: string | null;
	corpusHash?: string;
	/** Receipts in the split that no pass could attempt, and why. */
	excluded: { count: number; reason: string }[];
	generatedAt?: string;
};

function pct(value: number | null): string {
	return value === null ? "n/a" : `${value.toFixed(1)}%`;
}

export function renderAnchoringReport(
	anchoring: Anchoring,
	meta: AnchoringMeta,
): string {
	const lines: string[] = [
		"# Residual anchoring bias in the gold labels",
		"",
		"The gold set was transcribed by Claude and then verified by hand, so it is not independent",
		"evidence for a Claude extractor. The reconciliation oracles already validate the money, so",
		"the exposure is confined to the fields with no oracle — above all `rawName`. This measures",
		"how large that exposure actually is.",
		"",
		"## Setup",
		"",
		`- Receipts: ${anchoring.receipts} (split \`${meta.split}\`, prep \`${meta.prep}\`)`,
		`- Blind passes: ${Object.entries(meta.models)
			.map(([pass, model]) => `\`${pass}\` = \`${model}\``)
			.join(", ")}`,
		`- Prompt: \`${meta.promptFile}\` (${meta.promptHash}) — identical for both passes`,
		`- Runs: ${Object.entries(meta.runIds)
			.map(([pass, runId]) => `\`${pass}\` → \`${runId}\``)
			.join(", ")}`,
		meta.gitSha ? `- Git SHA: \`${meta.gitSha}\`` : "",
		meta.corpusHash ? `- Corpus hash: \`${meta.corpusHash}\`` : "",
		`- Generated: ${meta.generatedAt ?? new Date().toISOString()}`,
		"",
	].filter(Boolean);

	if (meta.excluded.length > 0) {
		lines.push("Excluded from the sample:", "");
		for (const { count, reason } of meta.excluded) {
			lines.push(`- ${count} receipt(s) — ${reason}`);
		}
		lines.push("");
	}

	lines.push(
		"## Agreement with gold",
		"",
		`\`${HEADLINE_BLIND_FIELD}\` is reported separately from the oracle-free set as a whole: it is the`,
		"field with no oracle at all, the one with the most comparisons per receipt, and the one the",
		"app's entity resolution depends on. Averaging it together with near-constant fields like",
		"`unit` would dilute exactly the signal being measured.",
		"",
		`| pass | ${HEADLINE_BLIND_FIELD} agreed / compared | rate | all oracle-free fields | rate | hard failures |`,
		"|---|---|---|---|---|---|",
	);
	for (const pass of anchoring.passes) {
		lines.push(
			`| \`${pass.pass}\` | ${pass.headlineAgreed} / ${pass.headlineCompared} | ${pct(pass.headlineAgreementPoints)} | ${pass.overallAgreed} / ${pass.overallCompared} | ${pct(pass.overallAgreementPoints)} | ${pass.failedReceipts.length} |`,
		);
	}

	lines.push(
		"",
		"## The family delta",
		"",
		"How much more often each Claude pass agrees with gold than the non-Claude reference does,",
		`on \`${HEADLINE_BLIND_FIELD}\`.`,
		"",
		"**These are upper bounds on the flattery, not the flattery itself.** Part of any excess may",
		"simply be Claude reading receipts more accurately — which is the very thing a cross-vendor",
		"comparison exists to measure. Only the adjudicated rows below separate the two.",
		"",
		"The passes read the same lines, so each delta is tested paired (McNemar's), over the lines",
		"where exactly one of the two agreed with gold:",
		"",
		`| Claude pass | delta vs \`${meta.referencePass}\` | Claude-only agreements | reference-only | neither | z |`,
		"|---|---|---|---|---|---|",
	);
	for (const delta of anchoring.familyDeltas) {
		const d = delta.discordance;
		lines.push(
			`| \`${delta.pass}\` | ${delta.deltaPoints >= 0 ? "+" : ""}${delta.deltaPoints.toFixed(1)} pts | ${d.claudeOnlyAgrees} | ${d.referenceOnlyAgrees} | ${d.neitherAgrees} | ${d.z === null ? "n/a" : d.z.toFixed(2)} |`,
		);
	}
	lines.push("");

	const v = anchoring.headlineVerdicts;
	lines.push(
		"## Adjudicated disagreements",
		"",
		`Every \`${HEADLINE_BLIND_FIELD}\` disagreement, ruled on by eye against the receipt image:`,
		"",
		"| verdict | count |",
		"|---|---|",
		`| gold wrong, blind right | ${v["gold-wrong"]} |`,
		`| gold right, blind wrong | ${v["gold-right"]} |`,
		`| both wrong | ${v["both-wrong"]} |`,
		`| equivalent (cosmetic) | ${v.equivalent} |`,
		`| image does not settle it | ${v.unreadable} |`,
		`| not yet adjudicated | ${v.unadjudicated} |`,
		"",
		`Gold error rate on \`${HEADLINE_BLIND_FIELD}\`: **${pct(anchoring.goldErrorFloorPoints)}** —`,
		"**a floor, not an estimate.** A gold error that both blind passes happen to reproduce",
		"produces no disagreement and is invisible to this method. The true rate is at least this.",
		"",
		"## The handicap",
		"",
		"The directly usable number: the share of each pass's score that comes from agreeing with a",
		"label a human ruled wrong.",
		"",
		"| pass | reproduced gold errors | handicap |",
		"|---|---|---|",
	);
	for (const pass of anchoring.passes) {
		lines.push(
			`| \`${pass.pass}\` | ${pass.reproducedGoldErrors} | ${pct(pass.handicapPoints)} |`,
		);
	}

	lines.push(
		"",
		"## How this gates the cross-vendor comparison",
		"",
		"`feat/bench-adapters-frontier` is not blocked by this number, and no threshold aborts it.",
		"The rule is that every cross-vendor table carries the handicap above as an explicit",
		`uncertainty band on the Anthropic column's \`${HEADLINE_BLIND_FIELD}\` score. Where the`,
		"measured vendor gap is larger than the band, the comparison stands on its own. Where it is",
		"not, the table says the gap is within the anchoring band rather than naming a winner.",
		"",
		"## What this does not measure",
		"",
		"- **Errors both passes reproduce.** See the floor caveat above.",
		"- **The gold process itself.** Gold was produced by careful transcription with a human in the",
		"  loop; these passes are single-shot extraction calls under the bench's own prompt. A",
		"  disagreement can therefore be prompt-shaped rather than perception-shaped.",
		`- **Fields with an oracle.** Money, quantities and EANs are validated arithmetically and are`,
		"  out of scope here by design.",
		"- **The rest of the corpus.** Measured on one split only. The claim that it generalizes rests",
		"  on the labelling process having been uniform across all receipts, not on sampling.",
		"",
	);

	return `${lines.join("\n")}\n`;
}
