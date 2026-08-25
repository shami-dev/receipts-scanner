/**
 * `bench run --config <adapterId>:<model> --split <dev|test> [--prep <name>]
 * [--repeat <n>] [--allow-floating]`
 *
 * Calls the given adapter over every receipt in the split, writing one
 * artifact per (receipt, repeat) to `bench/runs/<runId>/` plus a
 * `manifest.json` recording exactly what produced them. Costs real money —
 * see `bench/README.md` before running this against `test`.
 *
 * `--config routed:<objective>` runs the meta-config instead: the frozen
 * `bench/routing.json` picks a different `(adapter, model, prep)` per
 * receipt from that receipt's input class. It takes no `--prep` — choosing
 * one is the router's whole job — and it refuses to run against a corpus
 * other than the one the table was derived on, because a table is only
 * frozen with respect to the receipts it was frozen against.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unpinnedReason } from "../adapters/floating-alias";
import { getAdapter } from "../adapters/registry";
import type { ExtractionAdapter, RunConfig } from "../adapters/types";
import { CORPUS_DIR, lengthStratumOf, loadCorpus } from "../corpus";
import {
	buildRunId,
	corpusHash,
	currentGitSha,
	hashPrompt,
	type RunManifest,
} from "../manifest";
import type { PrepName } from "../prep";
import { formatSpend, summarizeSpend } from "../pricing";
import { preflightRouted, runAllRouted } from "../routed-run";
import {
	formatRouteTarget,
	loadRoutingTable,
	type RoutingTable,
	routingTableHash,
} from "../routing";
import {
	type ReceiptSource,
	RUNS_DIR,
	type RunArtifact,
	runAll,
	writeArtifact,
} from "../runner";
import { assignSplits } from "../split";
import { incrementTestTouches } from "../test-touches";
import {
	type Args,
	parseObjective,
	parseRunArgs,
	ROUTED_ADAPTER_ID,
} from "./run-args";

const PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	"prompts",
	"extract.v1.md",
);

type Execution = {
	runId: string;
	artifacts: RunArtifact[];
	/** Everything about the run that is not shared by both modes. */
	manifest: Pick<
		RunManifest,
		| "adapter"
		| "adapterVersion"
		| "model"
		| "prep"
		| "promptFile"
		| "promptHash"
		| "routing"
	>;
	touchKey: string;
	/** What to name in an "unpriced" message — one model, or every model the router could reach. */
	spendLabel: string;
};

function loadPrompt(): string {
	return readFileSync(PROMPT_PATH, "utf-8");
}

// A doc parser has a fixed output schema and takes no instructions, so it
// gets no prompt at all rather than one it would silently ignore — and the
// manifest records `null` instead of a hash that changed nothing.
function runConfigFor(
	adapter: ExtractionAdapter,
	model: string,
	prompt: string,
): RunConfig {
	const used = adapter.usesPrompt === false ? null : prompt;
	return { model, prompt: used, promptHash: used && hashPrompt(used) };
}

async function runSingleConfig(
	args: Args & { prep: PrepName },
	sources: ReceiptSource[],
): Promise<Execution> {
	const adapter = getAdapter(args.adapterId);
	if (!adapter) {
		throw new Error(`unknown adapter "${args.adapterId}"`);
	}

	const missingEnv = adapter.requiredEnv.filter((key) => !process.env[key]);
	if (missingEnv.length > 0) {
		throw new Error(
			`adapter "${adapter.id}" requires ${missingEnv.join(", ")}, not set in this environment`,
		);
	}

	const unpinned = unpinnedReason(adapter, args.model);
	if (unpinned && !args.allowFloating) {
		throw new Error(
			`${unpinned} — pass --allow-floating to run it anyway, or pin a version for a reproducible result`,
		);
	}

	const runConfig = runConfigFor(adapter, args.model, loadPrompt());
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

	return {
		runId,
		artifacts,
		manifest: {
			adapter: adapter.id,
			adapterVersion: adapter.version,
			model: args.model,
			prep: args.prep,
			promptFile: runConfig.prompt === null ? null : "prompts/extract.v1.md",
			promptHash: runConfig.promptHash,
		},
		touchKey: `${adapter.id}:${args.model}:${args.prep}`,
		spendLabel: args.model,
	};
}

/**
 * The freeze check. A table is frozen against the corpus it was derived on:
 * add a receipt, or fix a gold value, and the dev evidence behind every route
 * has shifted underneath it. Re-deriving is cheap (scoring is free), so this
 * is an error rather than a warning.
 */
function assertTableMatchesCorpus(
	table: RoutingTable,
	currentCorpusHash: string,
): void {
	if (table.derivedFrom.corpusHash !== currentCorpusHash) {
		throw new Error(
			`routing table was derived against corpus ${table.derivedFrom.corpusHash}, but this corpus is ${currentCorpusHash} — re-run "bench derive-routing" before routing against it`,
		);
	}
}

async function runRouted(
	args: Args,
	sources: ReceiptSource[],
	currentCorpusHash: string,
): Promise<Execution> {
	const objective = parseObjective(args.model);
	const table = loadRoutingTable();
	assertTableMatchesCorpus(table, currentCorpusHash);

	const preflight = preflightRouted(
		table,
		objective,
		getAdapter,
		unpinnedReason,
	);
	if (preflight.unknownAdapters.length > 0) {
		throw new Error(
			`routing table names unknown adapter(s): ${preflight.unknownAdapters.join(", ")}`,
		);
	}
	if (preflight.missingEnv.length > 0) {
		const detail = preflight.missingEnv
			.map(({ target, keys }) => `${target} needs ${keys.join(", ")}`)
			.join("; ");
		throw new Error(
			`routed run cannot start — ${detail}. Every config the table can reach must be runnable, or the router would silently skip a whole input class.`,
		);
	}
	if (preflight.unpinned.length > 0 && !args.allowFloating) {
		const detail = preflight.unpinned
			.map(({ target, reason }) => `${target}: ${reason}`)
			.join("; ");
		throw new Error(
			`${detail} — pass --allow-floating to run it anyway, or route to a pinned version`,
		);
	}

	const prompt = loadPrompt();
	const tableHash = routingTableHash(table);
	const runId = buildRunId(ROUTED_ADAPTER_ID, objective, "routed", args.split);
	console.log(
		`run ${runId}: ${sources.length} receipt(s) x${args.repeat} repeat(s), routing table ${tableHash} over ${preflight.targets.length} target config(s)`,
	);

	const artifacts = await runAllRouted(sources, table, objective, args.repeat, {
		getAdapter,
		makeRunConfig: (adapter, model) => runConfigFor(adapter, model, prompt),
	});

	return {
		runId,
		artifacts,
		manifest: {
			adapter: ROUTED_ADAPTER_ID,
			adapterVersion: `routing-table-v${table.version}`,
			model: objective,
			prep: "routed",
			// Every prompt-driven target used this file; the promptless ones
			// ignored it, which each artifact's own route makes checkable.
			promptFile: "prompts/extract.v1.md",
			promptHash: hashPrompt(prompt),
			routing: {
				objective,
				tableHash,
				derivedFromRunIds: table.derivedFrom.runIds,
			},
		},
		touchKey: `${ROUTED_ADAPTER_ID}:${objective}:${tableHash}`,
		spendLabel: preflight.targets.join(", "),
	};
}

function summarizeRoutes(artifacts: RunArtifact[]): string[] {
	const counts = new Map<string, number>();
	for (const artifact of artifacts) {
		if (!artifact.route) continue;
		const key = `${artifact.route.inputClass} -> ${formatRouteTarget(artifact.route)}${artifact.route.decision === "fallback" ? " (fallback)" : ""}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([key, count]) => `  ${key}: ${count} receipt(s)`);
}

async function main() {
	const args = parseRunArgs(process.argv.slice(2));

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

	const sources: ReceiptSource[] = targets.map(({ gold }) => ({
		id: gold.id,
		strata: gold.strata,
		file: gold.source.file,
		bytes: readFileSync(join(CORPUS_DIR, gold.source.file)),
	}));

	const currentCorpusHash = corpusHash(entries);
	const execution =
		args.prep === null
			? await runRouted(args, sources, currentCorpusHash)
			: await runSingleConfig({ ...args, prep: args.prep }, sources);

	for (const artifact of execution.artifacts) {
		writeArtifact(RUNS_DIR, execution.runId, artifact);
	}

	const manifest: RunManifest = {
		runId: execution.runId,
		...execution.manifest,
		split: args.split,
		repeat: args.repeat,
		allowFloating: args.allowFloating,
		gitSha: currentGitSha(),
		corpusHash: currentCorpusHash,
		createdAt: new Date().toISOString(),
		testTouchCount:
			args.split === "test"
				? incrementTestTouches(execution.touchKey)
				: undefined,
	};
	mkdirSync(join(RUNS_DIR, execution.runId), { recursive: true });
	writeFileSync(
		join(RUNS_DIR, execution.runId, "manifest.json"),
		`${JSON.stringify(manifest, null, 2)}\n`,
	);

	const extracted = execution.artifacts.filter((a) => a.status === "extracted");
	const skipped = execution.artifacts.filter((a) => a.status === "skipped");
	const hardFailures = extracted.filter((a) => a.result.receipt === null);
	const spend = summarizeSpend(extracted.map((a) => a.result.usage?.costUsd));
	console.log(
		`${extracted.length} extracted (${hardFailures.length} hard failure(s)), ${skipped.length} skipped, ${formatSpend(spend, execution.spendLabel)}`,
	);
	for (const line of summarizeRoutes(execution.artifacts)) console.log(line);
	console.log(`bench report --run ${execution.runId}`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
