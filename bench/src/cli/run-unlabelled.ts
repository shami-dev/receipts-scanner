/**
 * `bench run-unlabelled --config <adapterId>:<model> [--prep <name>]
 * [--limit <n>] [--allow-floating]`
 *
 * Calls the given adapter over every receipt in `bench/corpus/unlabelled/`
 * (or the first `--limit` of them), writing one artifact per receipt to
 * `bench/runs/<runId>/` plus a manifest, exactly like `bench run` — but over
 * an unlabelled, unbounded corpus, with no split, no repeat and no strategy.
 * Costs real money and there is no split to bound it — start with `--limit`
 * on a large directory rather than running the whole thing unattended.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAdapter } from "../adapters/registry";
import type { RunConfig } from "../adapters/types";
import {
	buildUnlabelledRunId,
	currentGitSha,
	hashPrompt,
	type UnlabelledRunManifest,
	unlabelledCorpusHash,
} from "../manifest";
import { formatSpend, summarizeSpend } from "../pricing";
import { RUNS_DIR, runAll, writeArtifact } from "../runner";
import { loadUnlabelledCorpus } from "../unlabelled-corpus";
import { assertRunnable } from "./assert-runnable";
import { parseRunUnlabelledArgs } from "./run-unlabelled-args";

const PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	"prompts",
	"extract.v1.md",
);

function loadPrompt(): string {
	return readFileSync(PROMPT_PATH, "utf-8");
}

async function main() {
	const args = parseRunUnlabelledArgs(process.argv.slice(2));

	const adapter = getAdapter(args.adapterId);
	if (!adapter) throw new Error(`unknown adapter "${args.adapterId}"`);
	assertRunnable(adapter, args.model, args.allowFloating);

	const { sources, errors } = loadUnlabelledCorpus();
	if (errors.length > 0) {
		throw new Error(
			`corpus/unlabelled/ has ${errors.length} problem(s): ${errors
				.map((e) => `${e.file}: ${e.message}`)
				.join("; ")}`,
		);
	}
	if (sources.length === 0) {
		throw new Error(
			"corpus/unlabelled/ is empty — add receipt photos or PDFs there first",
		);
	}
	const targets =
		args.limit === undefined ? sources : sources.slice(0, args.limit);

	const prompt = adapter.usesPrompt === false ? null : loadPrompt();
	const runConfig: RunConfig = {
		model: args.model,
		prompt,
		promptHash: prompt ? hashPrompt(prompt) : null,
	};

	const runId = buildUnlabelledRunId(adapter.id, args.model, args.prep);
	console.log(
		`run ${runId}: ${targets.length} unlabelled receipt(s) (of ${sources.length} on disk)`,
	);

	const artifacts = await runAll(adapter, targets, args.prep, runConfig, 1);
	for (const artifact of artifacts) {
		writeArtifact(RUNS_DIR, runId, artifact);
	}

	const manifest: UnlabelledRunManifest = {
		runId,
		adapter: adapter.id,
		adapterVersion: adapter.version,
		model: args.model,
		prep: args.prep,
		promptFile: prompt === null ? null : "prompts/extract.v1.md",
		promptHash: runConfig.promptHash,
		gitSha: currentGitSha(),
		corpusHash: unlabelledCorpusHash(targets),
		receiptCount: targets.length,
		allowFloating: args.allowFloating,
		createdAt: new Date().toISOString(),
	};
	mkdirSync(join(RUNS_DIR, runId), { recursive: true });
	writeFileSync(
		join(RUNS_DIR, runId, "manifest.json"),
		`${JSON.stringify(manifest, null, 2)}\n`,
	);

	const extracted = artifacts.filter((a) => a.status === "extracted");
	const skipped = artifacts.filter((a) => a.status === "skipped");
	const hardFailures = extracted.filter((a) => a.result.receipt === null);
	const spend = summarizeSpend(extracted.map((a) => a.result.usage?.costUsd));
	console.log(
		`${extracted.length} extracted (${hardFailures.length} hard failure(s)), ${skipped.length} skipped, ${formatSpend(spend, args.model)}`,
	);
	console.log(`bench report-unlabelled --run ${runId}`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
