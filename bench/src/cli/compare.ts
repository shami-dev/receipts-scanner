/**
 * `bench compare --a <runId> --b <runId> [--out <path>]`
 *
 * Scores two runs (via `scoreRun`, the same path `bench report` uses),
 * pairs them by receipt id, and writes the paired-bootstrap head-to-head to
 * `bench/results/` — clean-experiment rule 5, and PR-6's deliverable per the
 * bench plan ("anthropic-vision + gemini-vision, head-to-head with paired
 * bootstrap"). Free and network-free: reads only what `bench run` already
 * wrote to disk for each run.
 *
 * Refuses to compare two runs from different splits — a dev/test head-to-head
 * is not a comparison, it is two different experiments.
 */

import { join } from "node:path";
import {
	meanPerReceipt,
	pairedBootstrap,
	pairMeans,
	renderComparisonReport,
	writeReport,
} from "../score";
import { scoreRun } from "../score-run";
import { metricExtractor, parseCompareArgs } from "./compare-args";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function main() {
	const args = parseCompareArgs(process.argv.slice(2));

	const runA = scoreRun(args.a, { intersect: args.intersect });
	const runB = scoreRun(args.b, { intersect: args.intersect });

	if (runA.manifest.split !== runB.manifest.split) {
		throw new Error(
			`cannot compare a "${runA.manifest.split}" run against a "${runB.manifest.split}" run — pick two runs on the same split`,
		);
	}

	// The strategy is part of the config's identity: a repair run and the
	// single run it is being compared against differ in nothing else, and two
	// identically-labelled columns would make the comparison unreadable.
	const configId = (manifest: (typeof runA)["manifest"]): string =>
		`${manifest.adapter}:${manifest.model}:${manifest.prep}${manifest.strategy ? `+${manifest.strategy.name}` : ""}`;
	const configA = configId(runA.manifest);
	const configB = configId(runB.manifest);

	// A multi-repeat run is paired on its per-receipt *mean across repeats* —
	// the whole point of `--repeat`: shrink the per-receipt draw noise (σ ≈ 2 pt
	// on lineF1) before the bootstrap. A single-repeat run collapses to applying
	// the metric to each score, exactly as the old `pairScores` path did.
	const extract = metricExtractor(args.metric);
	const meansA = meanPerReceipt(runA.repeats, extract);
	const meansB = meanPerReceipt(runB.repeats, extract);
	const pairs = pairMeans(meansA, meansB);
	const comparison = pairedBootstrap(pairs);

	const repeatsA = runA.repeatSummary.n;
	const repeatsB = runB.repeatSummary.n;

	const notes: string[] = [];
	if (pairs.length < meansA.size || pairs.length < meansB.size) {
		notes.push(
			`${meansA.size} receipt(s) scored for A, ${meansB.size} for B, but only ${pairs.length} were scored on both sides and are paired below.`,
		);
	}

	const markdown = renderComparisonReport(comparison, pairs, {
		configA,
		configB,
		metric: args.metric,
		split: runA.manifest.split,
		repeatsA,
		repeatsB,
		generatedAt: new Date().toISOString(),
		notes,
	});

	const out =
		args.out ?? join(RESULTS_DIR, `compare__${args.a}__vs__${args.b}.md`);
	writeReport(out, markdown, [...runA.forbidden, ...runB.forbidden]);
	console.log(`wrote ${out}`);
	console.log(
		`metric ${args.metric} · ${comparison.n} receipts paired · ${repeatsA}×/${repeatsB}× repeats · ${comparison.wins}W/${comparison.losses}L/${comparison.ties}T`,
	);
	console.log(
		`B − A meanDiff ${(comparison.meanDiff * 100).toFixed(1)} pt, 95% CI [${(comparison.ci95[0] * 100).toFixed(1)}, ${(comparison.ci95[1] * 100).toFixed(1)}] pt, n=${comparison.n}`,
	);
}

main();
