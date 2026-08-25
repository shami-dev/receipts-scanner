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
	pairedBootstrap,
	pairScores,
	renderComparisonReport,
	writeReport,
} from "../score";
import { scoreRun } from "../score-run";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function parseArgs(argv: string[]): { a: string; b: string; out?: string } {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const a = get("--a");
	const b = get("--b");
	if (!a || !b) throw new Error("--a <runId> and --b <runId> are required");
	return { a, b, out: get("--out") };
}

function main() {
	const args = parseArgs(process.argv.slice(2));

	const runA = scoreRun(args.a);
	const runB = scoreRun(args.b);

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

	const pairs = pairScores(runA.scores, runB.scores);
	const comparison = pairedBootstrap(pairs);

	const notes: string[] = [];
	if (pairs.length < runA.scores.length || pairs.length < runB.scores.length) {
		notes.push(
			`${runA.scores.length} receipt(s) scored for A, ${runB.scores.length} for B, but only ${pairs.length} were scored on both sides and are paired below.`,
		);
	}

	const markdown = renderComparisonReport(comparison, pairs, {
		configA,
		configB,
		metric: "receiptExact",
		split: runA.manifest.split,
		generatedAt: new Date().toISOString(),
		notes,
	});

	const out =
		args.out ?? join(RESULTS_DIR, `compare__${args.a}__vs__${args.b}.md`);
	writeReport(out, markdown, [...runA.forbidden, ...runB.forbidden]);
	console.log(`wrote ${out}`);
	console.log(
		`B − A meanDiff ${(comparison.meanDiff * 100).toFixed(1)} pt, 95% CI [${(comparison.ci95[0] * 100).toFixed(1)}, ${(comparison.ci95[1] * 100).toFixed(1)}] pt, n=${comparison.n}`,
	);
}

main();
