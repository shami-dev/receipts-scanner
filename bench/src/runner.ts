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
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	AdapterResult,
	ExtractionAdapter,
	RunConfig,
} from "./adapters/types";
import { CACHE_DIR } from "./cache";
import {
	type PreparedInput,
	type PrepDeps,
	type PrepName,
	prepare,
} from "./prep";

export const RUNS_DIR = join(import.meta.dirname, "..", "runs");

export type ReceiptSource = {
	id: string;
	strata: string[];
	/** Corpus-relative source filename — used only for prep's error message and cache-key readability. */
	file: string;
	bytes: Uint8Array;
};

export type RunArtifact =
	| {
			receiptId: string;
			repeat: number;
			status: "extracted";
			result: AdapterResult;
	  }
	| { receiptId: string; repeat: number; status: "skipped"; reason: string };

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
