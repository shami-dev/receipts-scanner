/**
 * Loads `bench/corpus/unlabelled/` — receipt photos and PDFs with no gold
 * file, scored only by the reconciliation oracles (`score/unlabelled.ts`).
 * This is where the bench's statistical power comes from once the oracles
 * are trusted: `loadCorpus()` tops out at the ~40 receipts worth
 * hand-verifying, but this directory can grow indefinitely, since nothing
 * here needs a transcription.
 *
 * Deliberately separate from `corpus.ts` rather than a mode of it: a labelled
 * receipt has a `<id>.gold.json` neighbour, and mixing the two loaders would
 * make it easy to accidentally oracle-score a receipt that already has a
 * label — silently wasting it, and, if it accidentally happens to it, its
 * gold header (`transactionDate`) never getting the field-level scoring it
 * paid for.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { CORPUS_DIR } from "./corpus";
import type { ReceiptSource } from "./runner";

export const UNLABELLED_DIR = join(CORPUS_DIR, "unlabelled");

const GOLD_SUFFIX = ".gold.json";

/** Files a directory listing can contain that are never receipt sources. */
const IGNORED_FILES = new Set([".gitkeep", ".DS_Store"]);

export type UnlabelledLoadError = {
	file: string;
	message: string;
};

export type UnlabelledLoadResult = {
	sources: ReceiptSource[];
	errors: UnlabelledLoadError[];
};

/**
 * Every non-ignored file in the unlabelled directory, sorted for a
 * deterministic `--limit`. A `.gold.json` sitting in here is an error, not a
 * receipt to skip quietly — see the module note above.
 */
export function listUnlabelledFiles(dir: string = UNLABELLED_DIR): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((f) => !IGNORED_FILES.has(f))
		.sort();
}

/**
 * Reads every file in the unlabelled directory into a `ReceiptSource` the
 * runner already knows how to consume — the same type `cli/run.ts` builds
 * from the labelled corpus. `id` is the filename with its extension
 * stripped; two files that differ only in extension would collide, which is
 * reported as an error rather than silently overwriting one artifact with
 * the other's.
 */
export function loadUnlabelledCorpus(
	dir: string = UNLABELLED_DIR,
): UnlabelledLoadResult {
	const sources: ReceiptSource[] = [];
	const errors: UnlabelledLoadError[] = [];
	const seenIds = new Map<string, string>();

	for (const file of listUnlabelledFiles(dir)) {
		if (file.endsWith(GOLD_SUFFIX)) {
			errors.push({
				file,
				message:
					"a gold file has no place in corpus/unlabelled/ — a labelled receipt belongs in corpus/ so it gets full field-level scoring, not just the oracles",
			});
			continue;
		}

		const id = file.slice(0, file.length - extname(file).length);
		const collision = seenIds.get(id);
		if (collision) {
			errors.push({
				file,
				message: `id "${id}" collides with "${collision}" — two files must not share a basename`,
			});
			continue;
		}
		seenIds.set(id, file);

		sources.push({
			id,
			// Unlabelled receipts carry no gold strata; per-class breakdown
			// comes from `classifyInput()` on the prepared bytes instead.
			strata: [],
			file,
			bytes: readFileSync(join(dir, file)),
		});
	}

	return { sources, errors };
}
