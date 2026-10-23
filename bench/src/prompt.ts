/**
 * Where the extraction prompt lives, and how the bench reads it.
 *
 * The files are app code (`app/lib/prompts/extract.v*.md`) — the app ships the
 * config this bench chose, so both send the models the same instructions.
 * Which version that is comes from the app's own switch
 * (`app/lib/extraction-prompt-version.ts`), so a run always measures what the
 * app sends. `extract.v1.md` moved there byte-for-byte: its hash is unchanged,
 * and every stored run's `promptHash` still describes exactly its text.
 *
 * The app inlines the same file with Vite's `?raw` (see
 * `app/lib/extraction-prompt.server.ts`); the bench runs under `tsx` and reads
 * it off disk. `prompt.test.ts` pins each version's hash so neither side can
 * edit the bytes without a run of tests going red.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	EXTRACTION_PROMPT_VERSION,
	extractionPromptFile,
	extractionRequestText,
} from "../../app/lib/extraction-prompt-version";

/** Repo-relative, and what every manifest records as its `promptFile`. */
export const EXTRACT_PROMPT_FILE = extractionPromptFile(
	EXTRACTION_PROMPT_VERSION,
);

const EXTRACT_PROMPT_PATH = join(
	import.meta.dirname,
	"..",
	"..",
	EXTRACT_PROMPT_FILE,
);

export function loadExtractPrompt(): string {
	return readFileSync(EXTRACT_PROMPT_PATH, "utf-8");
}

/** The text every adapter sends with the receipt — the app's own, for the same version. */
export function extractRequestText(now: Date = new Date()): string {
	return extractionRequestText(EXTRACTION_PROMPT_VERSION, now);
}
