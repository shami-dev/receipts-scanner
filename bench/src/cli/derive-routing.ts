/**
 * `bench derive-routing --run <runId> [--run <runId> ...] --fallback
 * <adapter:model:prep> [--intersect] [--out <path>] [--table <path>]`
 *
 * Reads dev-split runs that already exist on disk, scores them (free — no
 * network, no provider), groups every receipt by the input class computed
 * from its own pixels, and writes the two artifacts this PR exists for:
 *
 * - `bench/routing.json` — the frozen table the `routed` meta-config reads.
 * - `bench/results/routing.md` — the evidence behind it, anonymized.
 *
 * It refuses anything that would make the freeze meaningless: a test-split
 * run as input, a routed run as input (circular), or two runs of the same
 * config where it cannot tell which one is current.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ADAPTER_IDS, getAdapter } from "../adapters/registry";
import { CORPUS_DIR, lengthStratumOf, loadCorpus } from "../corpus";
import {
	classifyInput,
	INPUT_CLASSES,
	type InputClass,
	LARGE_PHOTO_MEGAPIXELS,
	TALL_ASPECT_RATIO,
} from "../input-class";
import { corpusHash, currentGitSha } from "../manifest";
import { type PrepName, prepare } from "../prep";
import {
	formatRouteTarget,
	parseRouteTarget,
	parseRoutingTable,
	ROUTING_TABLE_PATH,
	ROUTING_TABLE_VERSION,
	type RouteTarget,
	type RoutingTable,
} from "../routing";
import {
	type CandidateRun,
	deriveAllClasses,
	fallbackMissingRequired,
	PRIMARY_METRIC,
} from "../routing-derive";
import { type ClassCensus, renderRoutingReport } from "../routing-report";
import { writeReport } from "../score";
import { scoreRun } from "../score-run";
import { assignSplits } from "../split";

const RESULTS_DIR = join(import.meta.dirname, "..", "..", "results");

const CLASS_RULES: Record<InputClass, string> = {
	"pdf-text-layer": "PDF whose embedded text layer has usable content",
	"pdf-no-text-layer": "PDF with no usable text layer (a scan)",
	"tall-narrow-render": `image with height/width >= ${TALL_ASPECT_RATIO}`,
	"large-photo": `image >= ${LARGE_PHOTO_MEGAPIXELS} MP that is not tall-and-narrow`,
	"small-image": "any other image, including one whose size could not be read",
};

type Args = {
	runIds: string[];
	fallback: RouteTarget;
	/** Passed through to every `scoreRun` — see `cli/report.ts`'s `--intersect`. A `--repeat`d dev run is now the normal input here, and one dropped receipt in one repeat should not make the whole derivation unrunnable except by re-billing the run. */
	intersect: boolean;
	out: string;
	tablePath: string;
};

// `parseRouteTarget` is `formatRouteTarget`'s inverse and lives beside it, so
// the id this CLI accepts cannot drift from the id its report prints.
function parseTarget(raw: string): RouteTarget {
	try {
		return parseRouteTarget(raw);
	} catch (error) {
		throw new Error(`--fallback ${(error as Error).message}`);
	}
}

function parseArgs(argv: string[]): Args {
	const runIds: string[] = [];
	for (let i = 0; i < argv.length; i += 1) {
		if (argv[i] === "--run" && argv[i + 1]) runIds.push(argv[i + 1]);
	}
	if (runIds.length === 0) {
		throw new Error("at least one --run <runId> is required");
	}

	const get = (flag: string): string | undefined => {
		const i = argv.indexOf(flag);
		return i === -1 ? undefined : argv[i + 1];
	};
	const fallback = get("--fallback");
	if (!fallback) {
		throw new Error(
			'--fallback "<adapter>:<model>:<prep>" is required — the config an input class with no dev evidence routes to',
		);
	}

	return {
		runIds,
		fallback: parseTarget(fallback),
		intersect: argv.includes("--intersect"),
		out: get("--out") ?? join(RESULTS_DIR, "routing.md"),
		tablePath: get("--table") ?? ROUTING_TABLE_PATH,
	};
}

async function main() {
	const args = parseArgs(process.argv.slice(2));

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

	// Classify every receipt from the `raw` prep — decode and probe only, the
	// same view `routed-run.ts` classifies from at run time. Cached, so this
	// costs nothing after the first pass over the corpus.
	const classOf = new Map<string, InputClass>();
	const strataOf = new Map<string, string[]>();
	for (const { gold } of entries) {
		const bytes = readFileSync(join(CORPUS_DIR, gold.source.file));
		const input = await prepare(
			{ file: gold.source.file, bytes },
			"raw",
			undefined,
			{},
		);
		classOf.set(gold.id, classifyInput(input));
		strataOf.set(gold.id, gold.strata);
	}

	const census: ClassCensus[] = INPUT_CLASSES.map((inputClass) => {
		const ids = entries
			.map(({ gold }) => gold.id)
			.filter((id) => classOf.get(id) === inputClass);
		const strataCounts = new Map<string, number>();
		for (const id of ids) {
			for (const stratum of strataOf.get(id) ?? []) {
				strataCounts.set(stratum, (strataCounts.get(stratum) ?? 0) + 1);
			}
		}
		return {
			inputClass,
			dev: ids.filter((id) => splits[id] === "dev").length,
			test: ids.filter((id) => splits[id] === "test").length,
			strata: [...strataCounts.entries()]
				.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
				.map(([stratum, count]) => ({ stratum, count })),
		};
	});

	const membership = new Map<InputClass, string[]>(
		INPUT_CLASSES.map((inputClass) => [
			inputClass,
			entries
				.map(({ gold }) => gold.id)
				.filter((id) => splits[id] === "dev" && classOf.get(id) === inputClass),
		]),
	);

	const runs: CandidateRun[] = [];
	const seenTargets = new Map<string, string>();
	const forbidden = new Set<string>();
	for (const runId of args.runIds) {
		const scored = scoreRun(runId, { intersect: args.intersect });
		if (scored.manifest.split !== "dev") {
			throw new Error(
				`run "${runId}" is a ${scored.manifest.split} run — a routing table derived from test data is exactly the bias this table exists to avoid`,
			);
		}
		if (scored.routes.size > 0) {
			throw new Error(
				`run "${runId}" is itself a routed run — deriving a table from one would fold the old table's choices into the new one`,
			);
		}
		// The call params are part of the target's identity, so they come from
		// the manifest the run actually recorded — two runs of one snapshot at
		// different reasoning efforts are two candidates, not a duplicate.
		const target: RouteTarget = {
			adapter: scored.manifest.adapter,
			model: scored.manifest.model,
			prep: scored.manifest.prep as PrepName,
			...(scored.manifest.reasoningEffort
				? { reasoningEffort: scored.manifest.reasoningEffort }
				: {}),
			...(scored.manifest.verbosity
				? { verbosity: scored.manifest.verbosity }
				: {}),
		};
		const id = formatRouteTarget(target);
		const duplicate = seenTargets.get(id);
		if (duplicate) {
			throw new Error(
				`runs "${duplicate}" and "${runId}" are both \`${id}\` — pass only the one that should count, rather than letting the derivation pick`,
			);
		}
		seenTargets.set(id, runId);
		for (const value of scored.forbidden) forbidden.add(value);
		runs.push({
			runId,
			target,
			repeats: scored.repeats.map((repeat) => repeat.scores),
		});
	}

	const fallbackId = formatRouteTarget(args.fallback);
	if (!seenTargets.has(fallbackId)) {
		throw new Error(
			`--fallback \`${fallbackId}\` is not among the candidate runs — an unmeasured fallback is a guess with no evidence at all behind it`,
		);
	}

	const derivations = deriveAllClasses(membership, runs);
	const generatedAt = new Date().toISOString();

	const routes = (pick: "accuracyWinner" | "valueWinner") => {
		const out: Partial<Record<InputClass, RouteTarget>> = {};
		for (const derivation of derivations) {
			const winner = derivation[pick];
			if (winner) out[derivation.inputClass] = winner.target;
		}
		return out;
	};

	const table: RoutingTable = parseRoutingTable({
		version: ROUTING_TABLE_VERSION,
		derivedFrom: {
			split: "dev",
			primaryMetric: PRIMARY_METRIC,
			runIds: args.runIds,
			corpusHash: corpusHash(entries),
			generatedAt,
		},
		objectives: {
			accuracy: { routes: routes("accuracyWinner"), fallback: args.fallback },
			"accuracy-per-euro": {
				routes: routes("valueWinner"),
				fallback: args.fallback,
			},
		},
	});

	// Named, not just counted: an unpriced config is the one thing most likely
	// to make this table wrong, because the rules sort it last on a tie and
	// drop it from the value ranking on a technicality rather than on evidence.
	//
	// "Unpriced" means no cost in *any* class, not in some class. A priced
	// config still reports no cost for a class where every call hard-failed
	// before billing anything (`anthropic-vision` against the two images over
	// its 8000px limit), and calling that a pricing gap would be wrong.
	const costsByConfig = new Map<string, (number | null)[]>();
	for (const derivation of derivations) {
		for (const candidate of derivation.candidates) {
			const id = formatRouteTarget(candidate.target);
			const seen = costsByConfig.get(id) ?? [];
			seen.push(candidate.metrics.costUsdPerReceipt);
			costsByConfig.set(id, seen);
		}
	}
	const unpriced = [...costsByConfig.entries()]
		.filter(([, costs]) => costs.every((cost) => cost === null))
		.map(([id]) => id)
		.sort();

	// Warned rather than refused: the fallback is a deliberate operator
	// choice, and the derivation should say what it costs rather than decide
	// it. See `fallbackMissingRequired` for why this reads the runs.
	const fallbackMissing = fallbackMissingRequired(runs, fallbackId);
	const notes = [
		...(fallbackMissing.length > 0
			? [
					`The fallback \`${fallbackId}\` cannot express ${fallbackMissing.length} required field(s) — ${fallbackMissing
						.map((f) => `\`${f}\``)
						.join(
							", ",
						)}. The same gate keeps it from winning any class, yet it still serves every class with no measured route, which are the inputs there is least evidence about. Pick a fallback that covers the contract.`,
				]
			: []),
		...(unpriced.length > 0
			? [
					`${unpriced.length} config(s) have no pinned price in \`pricing.json\` — ${unpriced
						.map((id) => `\`${id}\``)
						.join(
							", ",
						)} — so they are excluded from the accuracy-per-euro ranking and sorted last in any accuracy tie-break. That is a gap in what has been priced, not a finding about those configs; pinning a rate and re-deriving may well move a route.`,
				]
			: []),
		...(derivations.some((d) => d.candidates.some((c) => c.repeats > 1))
			? []
			: [
					"Every candidate is a single run: no config here has been repeated, so run-to-run spread is unmeasured and a small lead is not a lead (clean-experiment rule 4).",
				]),
		"Per-class receipt counts are single digits. A winner is the best config on the evidence available, which is not the same as a config that is better.",
		"Costs are per-receipt averages against `bench/pricing.json`, whose rates are pinned but not all reconciled against a real bill — see that file's own `source` notes before treating the value column as a budget.",
		"Classes are cut from pixels, not from labels, so the gold strata column can disagree with them; where it does, the class is what the router actually sees.",
	];

	// Tabs, not spaces: `routing.json` is committed, so Biome formats it like
	// every other checked-in file in this repo (unlike `runs/*/manifest.json`,
	// which is gitignored).
	writeFileSync(args.tablePath, `${JSON.stringify(table, null, "\t")}\n`);
	// Read off the registry rather than re-described here, so a new adapter
	// cannot land in a routing table without saying what it is.
	const pipelines = Object.fromEntries(
		ADAPTER_IDS.map((id) => [id, getAdapter(id)?.pipeline ?? ""]),
	);

	const markdown = renderRoutingReport({
		table,
		pipelines,
		derivations,
		census,
		classRules: CLASS_RULES,
		generatedAt,
		gitSha: currentGitSha(),
		notes,
	});
	writeReport(args.out, markdown, [...forbidden]);

	console.log(`wrote ${args.tablePath}`);
	console.log(`wrote ${args.out}`);
	for (const derivation of derivations) {
		const accuracy = derivation.accuracyWinner;
		const value = derivation.valueWinner;
		console.log(
			`${derivation.inputClass} (${derivation.classSize} dev): accuracy ${accuracy ? formatRouteTarget(accuracy.target) : "— fallback"}, value ${value ? formatRouteTarget(value.target) : "— fallback"}`,
		);
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
