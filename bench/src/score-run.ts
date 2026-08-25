/**
 * Loads a run's manifest and artifacts, scores them against the gold corpus,
 * and aggregates. Shared by `cli/report.ts` (scores one run) and
 * `cli/compare.ts` (scores two runs and pairs them) so the scoring path is
 * defined exactly once — a second, slightly-different copy in `compare.ts`
 * is exactly how two reports could quietly disagree about the same run.
 *
 * Network-free: reads only what `bench run` already wrote to disk.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAdapter } from "./adapters/registry";
import { loadCorpus } from "./corpus";
import type { RunManifest } from "./manifest";
import { RUNS_DIR, readArtifacts } from "./runner";
import {
	type Aggregate,
	aggregate,
	collectForbiddenStrings,
	type GoldEntry,
	type Prediction,
	type ReceiptScore,
	scoreReceipt,
} from "./score";

export type ScoredRun = {
	manifest: RunManifest;
	scores: ReceiptScore[];
	summary: Aggregate;
	forbidden: string[];
	skippedCount: number;
};

export function scoreRun(runId: string): ScoredRun {
	const manifest: RunManifest = JSON.parse(
		readFileSync(join(RUNS_DIR, runId, "manifest.json"), "utf-8"),
	);
	const adapter = getAdapter(manifest.adapter);
	if (!adapter) {
		throw new Error(`unknown adapter "${manifest.adapter}" in manifest`);
	}

	const { entries, errors } = loadCorpus();
	if (errors.length > 0) {
		throw new Error(`corpus has ${errors.length} validation error(s)`);
	}
	const goldById = new Map(entries.map((e) => [e.gold.id, e]));

	const artifacts = readArtifacts(RUNS_DIR, runId).filter(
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
			dateGranularity: adapter.dateGranularity,
			notAttempted: adapter.notAttemptedFields,
		});
	});

	if (scores.length === 0) {
		throw new Error(`run "${runId}" produced no extracted receipts to score`);
	}

	return {
		manifest,
		scores,
		summary: aggregate(scores),
		forbidden: collectForbiddenStrings(usedGolds),
		skippedCount: skipped.length,
	};
}
