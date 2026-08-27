/**
 * The `routed` meta-config: a strategy that reads the frozen routing table,
 * classifies each receipt from its own pixels, and dispatches it to whichever
 * `(adapter, model, prep)` that class was won by on dev. It is deliberately
 * **not** an `ExtractionAdapter` in `adapters/registry.ts` — it picks a prep,
 * and prep happens before an adapter is ever handed anything, so an adapter
 * is the wrong seam. It runs here and is scored like any other config.
 *
 * Classification always reads the `raw` prep, never the routed one: the
 * classes are defined over the source's real dimensions, and letting a prep
 * that resizes the image feed the decision that chooses that prep would be
 * circular. `raw` is decode-and-probe only, and every step of it is
 * content-addressed cached, so the extra prepare costs nothing after the
 * first time.
 */

import type { ExtractionAdapter, RunConfig } from "./adapters/types";
import { CACHE_DIR } from "./cache";
import { classifyInput, type InputClass } from "./input-class";
import { prepare } from "./prep";
import {
	formatRouteTarget,
	type ResolvedRoute,
	type RouteTarget,
	type RoutingObjective,
	type RoutingTable,
	resolveRoute,
} from "./routing";
import {
	type ReceiptSource,
	type RouteRecord,
	type RunArtifact,
	type RunnerDeps,
	runOneReceipt,
} from "./runner";

export type RoutedDeps = RunnerDeps & {
	/** Injected in tests; defaults to the real registry lookup at the call site in `cli/run.ts`. */
	getAdapter: (id: string) => ExtractionAdapter | undefined;
	/**
	 * Builds the per-adapter `RunConfig` — the shared prompt, or `null` for a
	 * promptless adapter. It takes the whole `RouteTarget`, not just the model,
	 * because a v2 target can carry `reasoningEffort`/`verbosity` and those have
	 * to reach the call: routing to `gpt-5.4-mini @ medium` and then sending no
	 * effort at all would run a config the table never measured.
	 */
	makeRunConfig: (adapter: ExtractionAdapter, target: RouteTarget) => RunConfig;
};

export async function classifySource(
	source: Pick<ReceiptSource, "file" | "bytes">,
	deps: Pick<RoutedDeps, "prepareFn" | "cacheDir" | "prepDeps">,
): Promise<InputClass> {
	const prepareFn = deps.prepareFn ?? prepare;
	const input = await prepareFn(
		{ file: source.file, bytes: source.bytes },
		"raw",
		deps.cacheDir ?? CACHE_DIR,
		deps.prepDeps ?? {},
	);
	return classifyInput(input);
}

function requireAdapter(
	route: ResolvedRoute,
	getAdapter: RoutedDeps["getAdapter"],
): ExtractionAdapter {
	const adapter = getAdapter(route.target.adapter);
	if (!adapter) {
		throw new Error(
			`routing table names unknown adapter "${route.target.adapter}" (route ${formatRouteTarget(route.target)})`,
		);
	}
	return adapter;
}

export async function runOneRouted(
	source: ReceiptSource,
	table: RoutingTable,
	objective: RoutingObjective,
	repeat: number,
	deps: RoutedDeps,
): Promise<RunArtifact> {
	const inputClass = await classifySource(source, deps);
	const route = resolveRoute(table, objective, inputClass);
	const adapter = requireAdapter(route, deps.getAdapter);
	const runConfig = deps.makeRunConfig(adapter, route.target);

	// Read the call params back off the `RunConfig` `makeRunConfig` actually
	// produced, not off `route.target` — the two can legitimately disagree
	// (`makeRunConfig` gates each axis on model support, same as a single-config
	// run does), and a `RouteRecord` naming a param the call never sent would
	// misdescribe what happened.
	const record: RouteRecord = {
		inputClass,
		decision: route.source,
		adapter: adapter.id,
		adapterVersion: adapter.version,
		model: route.target.model,
		prep: route.target.prep,
		...(runConfig.reasoningEffort
			? { reasoningEffort: runConfig.reasoningEffort }
			: {}),
		...(runConfig.verbosity ? { verbosity: runConfig.verbosity } : {}),
	};

	const artifact = await runOneReceipt(
		adapter,
		source,
		route.target.prep,
		runConfig,
		repeat,
		deps,
	);
	return { ...artifact, route: record };
}

export async function runAllRouted(
	sources: readonly ReceiptSource[],
	table: RoutingTable,
	objective: RoutingObjective,
	repeats: number,
	deps: RoutedDeps,
): Promise<RunArtifact[]> {
	const artifacts: RunArtifact[] = [];
	for (const source of sources) {
		for (let repeat = 0; repeat < repeats; repeat += 1) {
			artifacts.push(
				await runOneRouted(source, table, objective, repeat, deps),
			);
		}
	}
	return artifacts;
}

export type RoutedPreflight = {
	/** Every distinct config the table can dispatch to under this objective, including the fallback. */
	targets: string[];
	unknownAdapters: string[];
	missingEnv: { target: string; keys: string[] }[];
	unpinned: { target: string; reason: string }[];
};

/**
 * Everything that would make a routed run fail or be irreproducible, found
 * before the first paid call rather than nine receipts in: an adapter the
 * table names but the registry does not have, a missing API key, a target
 * whose version is not pinned.
 */
export function preflightRouted(
	table: RoutingTable,
	objective: RoutingObjective,
	getAdapter: RoutedDeps["getAdapter"],
	unpinnedReasonFor: (
		adapter: ExtractionAdapter,
		model: string,
	) => string | null,
	env: NodeJS.ProcessEnv = process.env,
): RoutedPreflight {
	const objectiveRoutes = table.objectives[objective];
	const all = [
		...Object.values(objectiveRoutes.routes),
		objectiveRoutes.fallback,
	];
	const seen = new Map<string, (typeof all)[number]>();
	for (const target of all) {
		if (target) seen.set(formatRouteTarget(target), target);
	}

	const preflight: RoutedPreflight = {
		targets: [...seen.keys()].sort(),
		unknownAdapters: [],
		missingEnv: [],
		unpinned: [],
	};

	for (const [id, target] of [...seen.entries()].sort()) {
		const adapter = getAdapter(target.adapter);
		if (!adapter) {
			preflight.unknownAdapters.push(target.adapter);
			continue;
		}
		const keys = adapter.requiredEnv.filter((key) => !env[key]);
		if (keys.length > 0) preflight.missingEnv.push({ target: id, keys });
		const reason = unpinnedReasonFor(adapter, target.model);
		if (reason) preflight.unpinned.push({ target: id, reason });
	}

	return preflight;
}
