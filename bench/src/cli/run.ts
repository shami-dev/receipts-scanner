/**
 * `bench run --config <adapterId>:<model> --split <dev|test> [--prep <name>]
 * [--repeat <n>] [--allow-floating]`
 *
 * Calls the given adapter over every receipt in the split, writing one
 * artifact per (receipt, repeat) to `bench/runs/<runId>/` plus a
 * `manifest.json` recording exactly what produced them. Costs real money —
 * see `bench/README.md` before running this against `test`.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unpinnedReason } from "../adapters/floating-alias";
import { getAdapter } from "../adapters/registry";
import { CORPUS_DIR, lengthStratumOf, loadCorpus } from "../corpus";
import {
	buildRunId,
	corpusHash,
	currentGitSha,
	hashPrompt,
	type RunManifest,
} from "../manifest";
import { PREP_NAMES, type PrepName } from "../prep";
import { formatSpend, summarizeSpend } from "../pricing";
import { RUNS_DIR, runAll, writeArtifact } from "../runner";
import { assignSplits, type SplitName } from "../split";
import { incrementTestTouches } from "../test-touches";

const PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	"prompts",
	"extract.v1.md",
);

type Args = {
	adapterId: string;
	model: string;
	prep: PrepName;
	split: SplitName;
	repeat: number;
	allowFloating: boolean;
};

function parseArgs(argv: string[]): Args {
	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};

	const config = get("--config");
	if (!config || !config.includes(":")) {
		throw new Error(
			'--config "<adapterId>:<model>" is required, e.g. --config openai-vision:gpt-4o-2024-11-20',
		);
	}
	const [adapterId, ...modelParts] = config.split(":");
	const model = modelParts.join(":");
	if (!adapterId || !model) {
		throw new Error(`--config must be "<adapterId>:<model>", got "${config}"`);
	}

	const split = get("--split");
	if (split !== "dev" && split !== "test") {
		throw new Error('--split "dev" or "test" is required');
	}

	const prep = get("--prep") ?? "raw";
	if (!(PREP_NAMES as readonly string[]).includes(prep)) {
		throw new Error(
			`--prep must be one of ${PREP_NAMES.join(", ")}, got "${prep}"`,
		);
	}

	const repeatRaw = get("--repeat") ?? "1";
	const repeat = Number.parseInt(repeatRaw, 10);
	if (!Number.isInteger(repeat) || repeat < 1) {
		throw new Error(`--repeat must be a positive integer, got "${repeatRaw}"`);
	}

	return {
		adapterId,
		model,
		prep: prep as PrepName,
		split,
		repeat,
		allowFloating: argv.includes("--allow-floating"),
	};
}

async function main() {
	const args = parseArgs(process.argv.slice(2));

	const adapter = getAdapter(args.adapterId);
	if (!adapter) {
		throw new Error(`unknown adapter "${args.adapterId}"`);
	}

	const missingEnv = adapter.requiredEnv.filter((key) => !process.env[key]);
	if (missingEnv.length > 0) {
		console.error(
			`skipped: adapter "${adapter.id}" requires ${missingEnv.join(", ")}, not set in this environment`,
		);
		process.exitCode = 1;
		return;
	}

	const unpinned = unpinnedReason(adapter, args.model);
	if (unpinned && !args.allowFloating) {
		throw new Error(
			`${unpinned} — pass --allow-floating to run it anyway, or pin a version for a reproducible result`,
		);
	}

	const { entries, errors } = loadCorpus();
	if (errors.length > 0) {
		throw new Error(
			`corpus has ${errors.length} validation error(s) — run "bench validate-corpus" first`,
		);
	}

	const splits = assignSplits(
		entries.map(({ gold }) => ({
			id: gold.id,
			capture: gold.source.capture,
			lengthStratum: lengthStratumOf(gold),
		})),
	);
	const targets = entries.filter(({ gold }) => splits[gold.id] === args.split);
	if (targets.length === 0) {
		throw new Error(`no corpus receipts assigned to split "${args.split}"`);
	}

	// A doc parser has a fixed output schema and takes no instructions, so it
	// gets no prompt at all rather than one it would silently ignore — and the
	// manifest records `null` instead of a hash that changed nothing.
	const prompt =
		adapter.usesPrompt === false ? null : readFileSync(PROMPT_PATH, "utf-8");
	const runConfig = {
		model: args.model,
		prompt,
		promptHash: prompt === null ? null : hashPrompt(prompt),
	};

	const sources = targets.map(({ gold }) => ({
		id: gold.id,
		strata: gold.strata,
		file: gold.source.file,
		bytes: readFileSync(join(CORPUS_DIR, gold.source.file)),
	}));

	const runId = buildRunId(adapter.id, args.model, args.prep, args.split);
	console.log(
		`run ${runId}: ${sources.length} receipt(s) x${args.repeat} repeat(s)`,
	);

	const artifacts = await runAll(
		adapter,
		sources,
		args.prep,
		runConfig,
		args.repeat,
	);
	for (const artifact of artifacts) writeArtifact(RUNS_DIR, runId, artifact);

	const manifest: RunManifest = {
		runId,
		adapter: adapter.id,
		adapterVersion: adapter.version,
		model: args.model,
		prep: args.prep,
		split: args.split,
		repeat: args.repeat,
		allowFloating: args.allowFloating,
		promptFile: prompt === null ? null : "prompts/extract.v1.md",
		promptHash: runConfig.promptHash,
		gitSha: currentGitSha(),
		corpusHash: corpusHash(entries),
		createdAt: new Date().toISOString(),
		testTouchCount:
			args.split === "test"
				? incrementTestTouches(`${adapter.id}:${args.model}:${args.prep}`)
				: undefined,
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
	console.log(`bench report --run ${runId}`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
