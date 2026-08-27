/**
 * Turns one `(adapter, model, prep)` config plus a list of receipts into
 * `AdapterResult`s, without touching the filesystem itself — reading the
 * corpus, resolving the split, and writing artifacts is `cli/run.ts`'s job.
 * Keeping this layer pure over its inputs is what lets it be unit-tested
 * with a fake adapter and in-memory bytes, the same way `score/` never
 * touches the corpus directly.
 *
 * Sequential by design, like `app/lib/openai.server.ts`'s existing
 * multi-file loop — this is a benchmark, not a service, and staying
 * sequential keeps `--repeat` runs from bursting past a provider's rate
 * limit.
 *
 * **The `tiled` prep's multi-call orchestration lives here, not in any
 * adapter.** `prepare()` hands back one `PreparedInput` whose `tiles` array
 * is populated when the source needed more than one strip; an adapter's
 * `extract()` still only ever receives one plain image at a time; this is
 * what `openai-vision.ts` means by "accepts whatever prep handed it without
 * caring which". This module calls `extract()` once per tile the adapter
 * accepts and folds the results into one via `merge-tiles.ts`, so adding
 * tiling support to a new adapter costs nothing beyond it accepting a
 * normal single image.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	AdapterResult,
	ExtractionAdapter,
	RunConfig,
} from "./adapters/types";
import { CACHE_DIR } from "./cache";
import type { ReasoningEffort, Verbosity } from "./call-params";
import type { InputClass } from "./input-class";
import { mergeTiledResults } from "./merge-tiles";
import {
	type PreparedInput,
	type PrepDeps,
	type PrepName,
	prepare,
} from "./prep";
import type { StrategyRecord } from "./strategy/types";

export const RUNS_DIR = join(import.meta.dirname, "..", "runs");

export type ReceiptSource = {
	id: string;
	strata: string[];
	/** Corpus-relative source filename — used only for prep's error message and cache-key readability. */
	file: string;
	bytes: Uint8Array;
};

/**
 * Which config actually handled this receipt, stamped on the artifact by
 * `routed-run.ts`. Absent on an ordinary single-config run, where the
 * manifest already says it once for every receipt — a routed run is the only
 * one where the answer differs per receipt, and scoring needs it per
 * receipt to pick up the right adapter's conventions.
 */
export type RouteRecord = {
	inputClass: InputClass;
	/** "measured" — the frozen table names a config for this class; "fallback" — it does not. */
	decision: "measured" | "fallback";
	adapter: string;
	adapterVersion: string;
	model: string;
	prep: PrepName;
	/** The route's call params, when it carries them — absent means none were sent, same as on a `RouteTarget`. */
	reasoningEffort?: ReasoningEffort;
	verbosity?: Verbosity;
};

/**
 * One receipt's outcome, plus the two optional records that exist precisely
 * because their answer differs *per receipt*: `route` (which config a routed
 * run dispatched this receipt to) and `strategy` (what a multi-call strategy
 * did to it, including every call it billed — `score-run.ts` prices those at
 * each call's own model rate). Both are absent from an ordinary
 * single-config, single-call run, where the manifest already says it once for
 * the whole run.
 */
export type RunArtifact =
	| {
			receiptId: string;
			repeat: number;
			status: "extracted";
			result: AdapterResult;
			route?: RouteRecord;
			strategy?: StrategyRecord;
	  }
	| {
			receiptId: string;
			repeat: number;
			status: "skipped";
			reason: string;
			route?: RouteRecord;
			strategy?: StrategyRecord;
	  };

export type PrepareFn = (
	source: { file: string; bytes: Uint8Array },
	prepName: PrepName,
	cacheDir: string,
	deps: PrepDeps,
) => Promise<PreparedInput>;

export type RunnerDeps = {
	prepareFn?: PrepareFn;
	cacheDir?: string;
	prepDeps?: PrepDeps;
};

async function runTiled(
	adapter: ExtractionAdapter,
	tiles: readonly PreparedInput[],
	runConfig: RunConfig,
): Promise<AdapterResult | { skippedReason: string }> {
	const acceptedTiles = tiles.filter((tile) => adapter.accepts(tile));
	if (acceptedTiles.length === 0) {
		return {
			skippedReason: `adapter "${adapter.id}" does not accept any of this receipt's ${tiles.length} tile(s)`,
		};
	}

	const results: AdapterResult[] = [];
	for (const tile of acceptedTiles) {
		results.push(await adapter.extract(tile, runConfig));
	}
	return mergeTiledResults(results, adapter.discountConvention);
}

export async function runOneReceipt(
	adapter: ExtractionAdapter,
	source: ReceiptSource,
	prepName: PrepName,
	runConfig: RunConfig,
	repeat: number,
	deps: RunnerDeps = {},
): Promise<RunArtifact> {
	const prepareFn = deps.prepareFn ?? prepare;
	const input = await prepareFn(
		{ file: source.file, bytes: source.bytes },
		prepName,
		deps.cacheDir ?? CACHE_DIR,
		deps.prepDeps ?? {},
	);

	if (input.tiles && input.tiles.length > 1) {
		const outcome = await runTiled(adapter, input.tiles, runConfig);
		if ("skippedReason" in outcome) {
			return {
				receiptId: source.id,
				repeat,
				status: "skipped",
				reason: outcome.skippedReason,
			};
		}
		return {
			receiptId: source.id,
			repeat,
			status: "extracted",
			result: outcome,
		};
	}

	if (!adapter.accepts(input)) {
		return {
			receiptId: source.id,
			repeat,
			status: "skipped",
			reason: `adapter "${adapter.id}" does not accept a "${input.kind}" input`,
		};
	}

	const result = await adapter.extract(input, runConfig);
	return { receiptId: source.id, repeat, status: "extracted", result };
}

export async function runAll(
	adapter: ExtractionAdapter,
	sources: readonly ReceiptSource[],
	prepName: PrepName,
	runConfig: RunConfig,
	repeats: number,
	deps: RunnerDeps = {},
): Promise<RunArtifact[]> {
	const artifacts: RunArtifact[] = [];
	for (const source of sources) {
		for (let repeat = 0; repeat < repeats; repeat += 1) {
			artifacts.push(
				await runOneReceipt(adapter, source, prepName, runConfig, repeat, deps),
			);
		}
	}
	return artifacts;
}

function artifactPath(
	runsDir: string,
	runId: string,
	artifact: RunArtifact,
): string {
	return join(
		runsDir,
		runId,
		`${artifact.receiptId}--r${artifact.repeat}.json`,
	);
}

export function writeArtifact(
	runsDir: string,
	runId: string,
	artifact: RunArtifact,
): void {
	const path = artifactPath(runsDir, runId, artifact);
	mkdirSync(join(runsDir, runId), { recursive: true });
	writeFileSync(path, `${JSON.stringify(artifact, null, 2)}\n`);
}

/** Reads every artifact file in `runs/<runId>/` back — everything except `manifest.json`. */
export function readArtifacts(runsDir: string, runId: string): RunArtifact[] {
	const dir = join(runsDir, runId);
	return readdirSync(dir)
		.filter((f) => f.endsWith(".json") && f !== "manifest.json")
		.map((f) => JSON.parse(readFileSync(join(dir, f), "utf-8")) as RunArtifact);
}
