/**
 * Where the extraction prompt lives, and how the bench reads it.
 *
 * The file is app code (`app/lib/prompts/extract.v1.md`) — the app ships the
 * config this bench chose, so both send the models the same instructions. It
 * moved there byte-for-byte: its hash is unchanged, and every stored run's
 * `promptHash` still describes exactly the text below.
 *
 * The app inlines the same file with Vite's `?raw` (see
 * `app/lib/extraction-prompt.server.ts`); the bench runs under `tsx` and reads
 * it off disk. `prompt.test.ts` pins the hash so neither side can edit the
 * bytes without a run of tests going red.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Repo-relative, and what every manifest records as its `promptFile`. */
export const EXTRACT_PROMPT_FILE = "app/lib/prompts/extract.v1.md";

const EXTRACT_PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	EXTRACT_PROMPT_FILE,
);

export function loadExtractPrompt(): string {
	return readFileSync(EXTRACT_PROMPT_PATH, "utf-8");
}
