/**
 * The extraction prompt, shared byte-for-byte with the bench.
 *
 * Each version under `app/lib/prompts/` is frozen once sent. Its SHA-256
 * prefix is the `promptHash` every bench run manifest under `bench/runs/`
 * records — `c94cac838173` for `extract.v1.md`, the file every labelled run so
 * far was scored against — and that is what makes those results comparable to
 * each other and to what the app sends. Editing one breaks that comparison, so
 * `bench/src/prompt.test.ts` fails the moment its bytes change. Which version
 * is live is `EXTRACTION_PROMPT_VERSION` (`extraction-prompt-version.ts`).
 *
 * Loaded with Vite's `?raw` rather than `readFileSync` because the server
 * bundle ships to a Vercel lambda that has no copy of the repo's files —
 * `?raw` inlines the text at build time. The bench, running under `tsx`, reads
 * the same path off disk instead (`bench/src/prompt.ts`). Two loaders, one
 * file: the bytes cannot drift.
 */

import { createHash } from "node:crypto";
import {
	EXTRACTION_PROMPT_VERSION,
	type ExtractionPromptVersion,
	extractionRequestText,
} from "./extraction-prompt-version";
import extractPromptV1 from "./prompts/extract.v1.md?raw";
import extractPromptV2 from "./prompts/extract.v2.md?raw";
import extractPromptV3 from "./prompts/extract.v3.md?raw";
import extractPromptV4 from "./prompts/extract.v4.md?raw";

/** Static imports, one per version: `?raw` can't take a path built at runtime. */
const EXTRACTION_PROMPTS: Record<ExtractionPromptVersion, string> = {
	v1: extractPromptV1,
	v2: extractPromptV2,
	v3: extractPromptV3,
	v4: extractPromptV4,
};

export const EXTRACTION_PROMPT = EXTRACTION_PROMPTS[EXTRACTION_PROMPT_VERSION];

/** The text sent with each receipt, matched to the live prompt. */
export function extractionRequest(now: Date = new Date()): string {
	return extractionRequestText(EXTRACTION_PROMPT_VERSION, now);
}

/**
 * A prompt's fingerprint, in the bench's own form (`hashPrompt` in
 * `bench/src/manifest.ts`): the first 12 hex characters of its SHA-256.
 */
export function hashPrompt(prompt: string): string {
	return createHash("sha256").update(prompt).digest("hex").slice(0, 12);
}

/** The live prompt's `promptHash`, as a bench run made with it would record. */
export const EXTRACTION_PROMPT_HASH = hashPrompt(EXTRACTION_PROMPT);
