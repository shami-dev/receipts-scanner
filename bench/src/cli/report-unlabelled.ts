/**
 * `bench report-unlabelled --run <runId> [--out <path>]`
 *
 * Reads the artifacts and manifest `bench run-unlabelled` wrote, scores them
 * by the reconciliation oracles alone (no gold), aggregates by `InputClass`,
 * and writes the Markdown report. Free and network-free, like `bench
 * report` — classifying an input only needs the `raw` prep's decode/probe
 * step, never a model call.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR } from "../cache";
import { classifyInput } from "../input-class";
import type { UnlabelledRunManifest } from "../manifest";
import { prepare } from "../prep";
import { loadPricing } from "../pricing";
import { RUNS_DIR, readArtifacts } from "../runner";
import type { Prediction } from "../score/receipt";
import {
	aggregateUnlabelled,
	scoreUnlabelledReceipt,
	type UnlabelledScore,
} from "../score/unlabelled";
import { renderUnlabelledReport } from "../score/unlabelled-report";
import { recomputedCostUsd } from "../score-run";
import { loadUnlabelledCorpus } from "../unlabelled-corpus";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function parseArgs(argv: string[]): { runId: string; out: string } {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const runId = get("--run");
	if (!runId) throw new Error("--run <runId> is required");
	return {
		runId,
		out: get("--out") ?? join(RESULTS_DIR, `unlabelled-${runId}.md`),
	};
}

async function scoreRun(runId: string): Promise<{
	manifest: UnlabelledRunManifest;
	scores: UnlabelledScore[];
	skippedCount: number;
}> {
	const manifest: UnlabelledRunManifest = JSON.parse(
		readFileSync(join(RUNS_DIR, runId, "manifest.json"), "utf-8"),
	);

	const { sources } = loadUnlabelledCorpus();
	const sourceById = new Map(sources.map((s) => [s.id, s]));

	const artifacts = readArtifacts(RUNS_DIR, runId).filter(
		(a) => a.repeat === 0,
	);
	const extracted = artifacts.filter((a) => a.status === "extracted");
	const skipped = artifacts.filter((a) => a.status === "skipped");
	if (extracted.length === 0) {
		throw new Error(`run "${runId}" produced no extracted receipts to score`);
	}

	const pricing = loadPricing();
	const scores: UnlabelledScore[] = [];
	for (const artifact of extracted) {
		const source = sourceById.get(artifact.receiptId);
		if (!source) {
			throw new Error(
				`artifact for "${artifact.receiptId}" has no matching file in corpus/unlabelled/ — was it removed since the run?`,
			);
		}
		const prepared = await prepare(
			{ file: source.file, bytes: source.bytes },
			"raw",
			CACHE_DIR,
		);
		const inputClass = classifyInput(prepared);

		const prediction: Prediction = {
			receipt: artifact.result.receipt,
			failure: artifact.result.failure,
			costUsd: recomputedCostUsd(
				pricing,
				manifest.model,
				artifact.result.usage,
			),
			latencyMs: artifact.result.latencyMs,
		};
		scores.push(
			scoreUnlabelledReceipt(artifact.receiptId, inputClass, prediction),
		);
	}

	return { manifest, scores, skippedCount: skipped.length };
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const { manifest, scores, skippedCount } = await scoreRun(args.runId);
	const summary = aggregateUnlabelled(scores);

	const notes = [
		`${skippedCount} receipt(s) skipped (config could not accept the prepared input for this run).`,
	];
	if (manifest.allowFloating) {
		notes.push(
			"this run was allowed to use an unpinned version, so re-running it later may not reproduce these numbers.",
		);
	}

	const markdown = renderUnlabelledReport(summary, {
		configId: `${manifest.adapter}:${manifest.model}:${manifest.prep}`,
		adapterVersion: manifest.adapterVersion,
		model: manifest.model,
		prompt: manifest.promptHash ?? "n/a",
		prep: manifest.prep,
		corpusHash: manifest.corpusHash,
		gitSha: manifest.gitSha ?? undefined,
		generatedAt: new Date().toISOString(),
		notes,
	});

	mkdirSync(RESULTS_DIR, { recursive: true });
	writeFileSync(args.out, markdown, "utf-8");
	console.log(`wrote ${args.out}`);
	console.log(
		`reconcilePassRate ${(summary.overall.reconcilePassRate * 100).toFixed(1)}%, ${scores.length} scored, ${skippedCount} skipped`,
	);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
