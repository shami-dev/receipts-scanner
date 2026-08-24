/**
 * `bench report --run <runId> [--out <path>]`
 *
 * Reads the artifacts and manifest a `bench run` wrote, scores them against
 * the gold corpus, and writes the anonymized Markdown report — the only
 * bench output ever committed. Free and network-free: this step never
 * calls a model, so a scorer bug is re-runnable against a stored run for
 * free (see `bench/README.md`'s caching section).
 *
 * Scope note: with `--repeat > 1`, only repeat index 0 is scored here. The
 * other repeats are still captured on disk for a future variance pass —
 * see the bench plan's clean-experiment rule 4 — this PR does not implement
 * the mean-and-range analysis itself.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAdapter } from "../adapters/registry";
import { loadCorpus } from "../corpus";
import type { RunManifest } from "../manifest";
import { RUNS_DIR, readArtifacts } from "../runner";
import {
	aggregate,
	collectForbiddenStrings,
	type GoldEntry,
	type Prediction,
	type ReportMeta,
	renderReport,
	scoreReceipt,
	writeReport,
} from "../score";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

function parseArgs(argv: string[]): { runId: string; out: string } {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const runId = get("--run");
	if (!runId) throw new Error("--run <runId> is required");
	return { runId, out: get("--out") ?? join(RESULTS_DIR, `${runId}.md`) };
}

function main() {
	const args = parseArgs(process.argv.slice(2));

	const manifest: RunManifest = JSON.parse(
		readFileSync(join(RUNS_DIR, args.runId, "manifest.json"), "utf-8"),
	);
	const adapter = getAdapter(manifest.adapter);
	if (!adapter)
		throw new Error(`unknown adapter "${manifest.adapter}" in manifest`);

	const { entries, errors } = loadCorpus();
	if (errors.length > 0) {
		throw new Error(`corpus has ${errors.length} validation error(s)`);
	}
	const goldById = new Map(entries.map((e) => [e.gold.id, e]));

	const artifacts = readArtifacts(RUNS_DIR, args.runId).filter(
		(a) => a.repeat === 0,
	);
	const skipped = artifacts.filter((a) => a.status === "skipped");
	const extracted = artifacts.filter((a) => a.status === "extracted");

	const usedGolds: GoldEntry[] = [];
	const scores = extracted.map((artifact) => {
		const entry = goldById.get(artifact.receiptId);
		if (!entry) {
			throw new Error(
				`artifact for "${artifact.receiptId}" has no matching gold file`,
			);
		}
		const gold: GoldEntry = {
			id: entry.gold.id,
			strata: entry.gold.strata,
			truth: entry.gold.truth,
		};
		usedGolds.push(gold);
		const prediction: Prediction = {
			receipt: artifact.result.receipt,
			failure: artifact.result.failure,
			costUsd: artifact.result.usage?.costUsd,
			latencyMs: artifact.result.latencyMs,
		};
		return scoreReceipt(gold, prediction, {
			discountConvention: adapter.discountConvention,
			notAttempted: adapter.notAttemptedFields,
		});
	});

	if (scores.length === 0) {
		throw new Error(
			`run "${args.runId}" produced no extracted receipts to score`,
		);
	}

	const summary = aggregate(scores);
	const forbidden = collectForbiddenStrings(usedGolds);

	const notes = [
		`${skipped.length} receipt(s) skipped (config could not accept the prepared input for this run).`,
	];
	if (manifest.repeat > 1) {
		notes.push(
			`this run captured ${manifest.repeat} repeats per receipt; this report scores repeat 0 only.`,
		);
	}

	const meta: ReportMeta = {
		configId: `${manifest.adapter}:${manifest.model}:${manifest.prep}`,
		adapterVersion: manifest.adapterVersion,
		model: manifest.model,
		prompt: manifest.promptHash,
		prep: manifest.prep,
		split: manifest.split,
		repeat: manifest.repeat,
		testTouchCount: manifest.testTouchCount,
		gitSha: manifest.gitSha ?? undefined,
		corpusHash: manifest.corpusHash,
		generatedAt: new Date().toISOString(),
		notes,
	};

	const markdown = renderReport(scores, summary, meta);
	writeReport(args.out, markdown, forbidden);
	console.log(`wrote ${args.out}`);
	console.log(
		`receiptExact ${(summary.overall.receiptExactRate * 100).toFixed(1)}%, ${scores.length} scored, ${skipped.length} skipped`,
	);
}

main();
