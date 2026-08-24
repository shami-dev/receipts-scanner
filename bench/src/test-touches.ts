/**
 * Clean-experiment rule: "the runner keeps a counter of how many times each
 * config has touched `test`, and the report prints it next to every test
 * number, so an eroding test set is visible rather than forgotten."
 *
 * One JSON file, keyed by configId (`adapter:model:prep`), incremented by
 * `cli/run.ts` only when `--split test` is used. Lives under `bench/runs/`,
 * which is gitignored — this is local bookkeeping, not a committed result.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { RUNS_DIR } from "./runner";

export const TEST_TOUCHES_PATH = join(RUNS_DIR, "test-touch-counts.json");

function readCounts(path: string): Record<string, number> {
	if (!existsSync(path)) return {};
	return JSON.parse(readFileSync(path, "utf-8"));
}

/** Increments and persists the count for `configId`, returning the new total. */
export function incrementTestTouches(
	configId: string,
	path: string = TEST_TOUCHES_PATH,
): number {
	const counts = readCounts(path);
	const next = (counts[configId] ?? 0) + 1;
	counts[configId] = next;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(counts, null, 2)}\n`);
	return next;
}
