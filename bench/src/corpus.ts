/**
 * Loads and validates bench/corpus/*.gold.json against the canonical schema.
 * The corpus is gitignored (real receipts — see bench/README.md), so this
 * only ever runs locally; CI never sees it.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type GoldFile, goldFileSchema, LENGTH_STRATA } from "./schema";

export const CORPUS_DIR = join(import.meta.dirname, "..", "corpus");
const GOLD_SUFFIX = ".gold.json";

export type CorpusEntry = {
	/** Basename, e.g. "2026-01-24_lidl_009.gold.json". */
	file: string;
	gold: GoldFile;
};

export type CorpusLoadError = {
	file: string;
	message: string;
};

export type CorpusLoadResult = {
	entries: CorpusEntry[];
	errors: CorpusLoadError[];
};

export function listGoldFiles(corpusDir: string = CORPUS_DIR): string[] {
	if (!existsSync(corpusDir)) return [];
	return readdirSync(corpusDir)
		.filter((f) => f.endsWith(GOLD_SUFFIX))
		.sort();
}

/**
 * Loads every gold file, validating shape (Zod), the id/filename convention,
 * and that the referenced source image/pdf actually exists. Collects every
 * failure instead of throwing on the first one, so `bench validate-corpus`
 * can report all of them in a single run.
 */
export function loadCorpus(corpusDir: string = CORPUS_DIR): CorpusLoadResult {
	const entries: CorpusEntry[] = [];
	const errors: CorpusLoadError[] = [];

	for (const file of listGoldFiles(corpusDir)) {
		const expectedId = file.slice(0, -GOLD_SUFFIX.length);
		let raw: unknown;
		try {
			raw = JSON.parse(readFileSync(join(corpusDir, file), "utf-8"));
		} catch (error) {
			errors.push({
				file,
				message: `invalid JSON: ${(error as Error).message}`,
			});
			continue;
		}

		const result = goldFileSchema.safeParse(raw);
		if (!result.success) {
			for (const issue of result.error.issues) {
				errors.push({
					file,
					message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
				});
			}
			continue;
		}

		const gold = result.data;
		if (gold.id !== expectedId) {
			errors.push({
				file,
				message: `id "${gold.id}" does not match filename (expected "${expectedId}")`,
			});
		}
		if (!existsSync(join(corpusDir, gold.source.file))) {
			errors.push({
				file,
				message: `source.file "${gold.source.file}" does not exist in ${corpusDir}`,
			});
		}

		entries.push({ file, gold });
	}

	return { entries, errors };
}

/** The single length-bucket stratum a gold file's `strata` array must carry — enforced by the schema. */
export function lengthStratumOf(gold: GoldFile): string {
	const found = gold.strata.find((s) =>
		(LENGTH_STRATA as readonly string[]).includes(s),
	);
	// goldFileSchema.superRefine already guarantees exactly one is present.
	return found as string;
}
