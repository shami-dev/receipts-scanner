/**
 * The extraction prompt, shared byte-for-byte with the bench.
 *
 * `app/lib/prompts/extract.v1.md` is the file every labelled bench run was
 * scored against; its SHA-256 prefix (`c94cac838173`, the `promptHash` in every
 * run manifest under `bench/runs/`) is what makes those results comparable to
 * each other and to what the app now sends. Editing it breaks that comparison,
 * so `bench/src/prompt.test.ts` fails the moment the bytes change.
 *
 * Loaded with Vite's `?raw` rather than `readFileSync` because the server
 * bundle ships to a Vercel lambda that has no copy of the repo's files —
 * `?raw` inlines the text at build time. The bench, running under `tsx`, reads
 * the same path off disk instead (`bench/src/prompt.ts`). Two loaders, one
 * file: the bytes cannot drift.
 */

import { createHash } from "node:crypto";
import extractPromptV1 from "./prompts/extract.v1.md?raw";

export const EXTRACTION_PROMPT = extractPromptV1;

/**
 * A prompt's fingerprint, in the bench's own form (`hashPrompt` in
 * `bench/src/manifest.ts`): the first 12 hex characters of its SHA-256.
 */
export function hashPrompt(prompt: string): string {
	return createHash("sha256").update(prompt).digest("hex").slice(0, 12);
}

/** `c94cac838173` — the `promptHash` every stored bench run records. */
export const EXTRACTION_PROMPT_HASH = hashPrompt(EXTRACTION_PROMPT);
