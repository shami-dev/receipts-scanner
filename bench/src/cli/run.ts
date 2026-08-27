/**
 * `bench run --config <adapterId>:<model> --split <dev|test> [--prep <name>]
 * [--repeat <n>] [--allow-floating]`
 *
 * Calls the given adapter over every receipt in the split, writing one
 * artifact per (receipt, repeat) to `bench/runs/<runId>/` plus a
 * `manifest.json` recording exactly what produced them. Costs real money —
 * see `bench/README.md` before running this against `test`.
 *
 * `--strategy <name>` swaps the single call for one of the multi-call
 * strategies in `bench/src/strategy/` (`reconcile-repair`,
 * `self-consistency`, `two-model-arbitrate`) — each of which bills more than
 * one call per receipt, so read its cost note before pointing it at a split.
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
import {
	supportsReasoningEffort,
	supportsVerbosity,
} from "../adapters/openai-client";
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
import {
	type ResolvedStrategy,
	resolveStrategy,
	runAllWithStrategy,
} from "../strategy/run";
import { summarizeStrategyRecords } from "../strategy/summary";
import {
	formatStrategy,
	type StrategySpec,
	strategyParams,
	strategySlug,
} from "../strategy/types";
import { incrementTestTouches } from "../test-touches";
import { assertRunnable } from "./assert-runnable";
import {
	type Args,
	parseObjective,
	parseRunArgs,
	type ReasoningEffort,
	ROUTED_ADAPTER_ID,
	type Verbosity,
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
		| "strategy"
		| "reasoningEffort"
		| "verbosity"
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
	reasoningEffort: ReasoningEffort | null = null,
	verbosity: Verbosity | null = null,
): RunConfig {
	const used = adapter.usesPrompt === false ? null : prompt;
	return {
		model,
		prompt: used,
		promptHash: used && hashPrompt(used),
		...(reasoningEffort ? { reasoningEffort } : {}),
		...(verbosity ? { verbosity } : {}),
	};
}

function resolveStrategyFor(
	adapter: ExtractionAdapter,
	args: Args & { prep: PrepName },
): ResolvedStrategy | null {
	if (args.strategy.name === "single") return null;
	const strategy = resolveStrategy(adapter, args.model, args.strategy, {
		getAdapter,
	});
	for (const target of strategy.extraTargets) {
		assertRunnable(target.adapter, target.model, args.allowFloating);
	}
	return strategy;
}

/** Every model a run can bill, for the "no pinned price" message. */
function spendLabelFor(
	model: string,
	strategy: ResolvedStrategy | null,
): string {
	const models = [
		model,
		...(strategy?.extraTargets ?? []).map((target) => target.model),
	];
	return [...new Set(models)].join(", ");
}

async function runSingleConfig(
	args: Args & { prep: PrepName },
	sources: ReceiptSource[],
): Promise<Execution> {
	const adapter = getAdapter(args.adapterId);
	if (!adapter) {
		throw new Error(`unknown adapter "${args.adapterId}"`);
	}

	assertRunnable(adapter, args.model, args.allowFloating);
	const strategy = resolveStrategyFor(adapter, args);

	// Both axes are OpenAI-Responses-API-only: gate them on the model here,
	// once, so a config that can never use either (a non-OpenAI adapter, or
	// an OpenAI model outside the reasoning-era regex) never gains a run-id
	// or touch-key segment for a param it never sends — that segment would
	// otherwise silently reset `incrementTestTouches`'s counter for every
	// pre-existing config the moment this axis shipped.
	const reasoningEffort = supportsReasoningEffort(args.model)
		? args.reasoningEffort
		: null;
	const verbosity = supportsVerbosity(args.model) ? args.verbosity : null;

	const runConfig = runConfigFor(
		adapter,
		args.model,
		loadPrompt(),
		reasoningEffort,
		verbosity,
	);
	const runId = buildRunId(
		adapter.id,
		args.model,
		args.prep,
		args.split,
		new Date(),
		strategySlug(args.strategy),
		reasoningEffort,
		verbosity,
	);
	console.log(
		`run ${runId}: ${sources.length} receipt(s) x${args.repeat} repeat(s)${strategy ? `, strategy ${formatStrategy(args.strategy)}` : ""}`,
	);

	const artifacts = strategy
		? await runAllWithStrategy(
				adapter,
				sources,
				args.prep,
				runConfig,
				strategy,
				args.repeat,
				{},
			)
		: await runAll(adapter, sources, args.prep, runConfig, args.repeat);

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
			...(runConfig.reasoningEffort
				? { reasoningEffort: runConfig.reasoningEffort }
				: {}),
			...(runConfig.verbosity ? { verbosity: runConfig.verbosity } : {}),
			...(strategy
				? {
						strategy: {
							name: args.strategy.name,
							params: strategyParams(args.strategy),
							promptFile: strategy.promptFile,
							promptHash: strategy.promptHash,
						},
					}
				: {}),
		},
		touchKey: `${adapter.id}:${args.model}:${args.prep}:${strategySlug(args.strategy)}${reasoningEffort ? `:${reasoningEffort}` : ""}${verbosity ? `:${verbosity}` : ""}`,
		spendLabel: spendLabelFor(args.model, strategy),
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
		// The route's own call params, not the CLI's: a routed run takes no
		// --reasoning-effort/--verbosity, so whatever the frozen table recorded
		// for the winning target is exactly what gets sent — gated on model
		// support the same way `runSingleConfig` gates the CLI's own flags just
		// above, so a target naming an axis its model cannot take never produces
		// a `RunConfig` that claims to have sent it.
		makeRunConfig: (adapter, target) =>
			runConfigFor(
				adapter,
				target.model,
				prompt,
				supportsReasoningEffort(target.model)
					? (target.reasoningEffort ?? null)
					: null,
				supportsVerbosity(target.model) ? (target.verbosity ?? null) : null,
			),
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

/** One console line about what the strategy did, or nothing at all for a `single` run. */
function summarizeStrategyRun(
	spec: StrategySpec,
	artifacts: RunArtifact[],
): string[] {
	const records = artifacts
		.map((artifact) => artifact.strategy)
		.filter((record) => record !== undefined);
	if (records.length === 0) return [];
	const summary = summarizeStrategyRecords(records);
	return [
		`  ${formatStrategy(spec)}: fired on ${summary.fired}/${summary.receipts}, changed ${summary.changed}, ${summary.calls} call(s) total (${summary.callsPerReceipt.toFixed(2)}/receipt)`,
	];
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
	for (const line of summarizeStrategyRun(args.strategy, execution.artifacts)) {
		console.log(line);
	}
	console.log(`bench report --run ${execution.runId}`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
