/**
 * Composes the prompt a repair or arbitration round is sent, out of the
 * shared extraction prompt, a committed strategy template, and the
 * candidate answer(s) the round is supposed to improve on.
 *
 * **Why this goes through `RunConfig.prompt` rather than a new adapter
 * method.** An adapter's contract is already "here is the full prompt text,
 * send it" — it never reads the filesystem and never composes anything. So a
 * repair round is the same call with different instructions, and every
 * prompt-driven adapter (OpenAI, Anthropic, Gemini, and the two composite
 * text pipelines) supports repair the moment it is registered, with no
 * per-adapter code and no chance of five subtly different repairs. The
 * fixed-schema doc parsers take no instructions at all and are refused a
 * strategy for exactly that reason (`run.ts`).
 *
 * The composed prompt therefore carries the candidate JSON, which means it
 * carries real receipt content — to the provider that just read the image
 * anyway. It is never hashed into a manifest and never written to
 * `results/`: the manifest records the hash of the committed *template*,
 * which is the part under experimental control.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReconciliationFailure } from "../../../app/lib/reconciliation";
import type { CanonicalReceipt } from "../schema";

const BENCH_DIR = join(import.meta.dirname, "..", "..");

/** Bench-relative, because that is how a manifest names a prompt file. */
export const REPAIR_PROMPT_FILE = "prompts/repair.v1.md";
export const ARBITRATE_PROMPT_FILE = "prompts/arbitrate.v1.md";

export function loadStrategyTemplate(file: string): string {
	return readFileSync(join(BENCH_DIR, file), "utf-8");
}

function jsonBlock(receipt: CanonicalReceipt): string {
	return ["```json", JSON.stringify(receipt, null, 2), "```"].join("\n");
}

/**
 * The failing oracles, as the model needs to see them: the check's name and
 * the message it produced, which already states the arithmetic that did not
 * hold (`app/lib/reconciliation.ts` writes them for a human).
 */
function failureList(failures: readonly ReconciliationFailure[]): string {
	return failures
		.map((failure) => `- \`${failure.oracle}\`: ${failure.message}`)
		.join("\n");
}

export function composeRepairPrompt(
	basePrompt: string,
	template: string,
	previous: CanonicalReceipt,
	failures: readonly ReconciliationFailure[],
): string {
	return [
		basePrompt.trimEnd(),
		"---",
		template.trimEnd(),
		"## Your previous answer",
		jsonBlock(previous),
		"## Checks it failed",
		failureList(failures),
	].join("\n\n");
}

export function composeArbitrationPrompt(
	basePrompt: string,
	template: string,
	candidateA: CanonicalReceipt,
	candidateB: CanonicalReceipt,
): string {
	return [
		basePrompt.trimEnd(),
		"---",
		template.trimEnd(),
		"## Candidate A",
		jsonBlock(candidateA),
		"## Candidate B",
		jsonBlock(candidateB),
	].join("\n\n");
}
