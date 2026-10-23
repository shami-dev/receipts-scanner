/**
 * The Claude half of the blind transcription check, shaped as an
 * `ExtractionAdapter` purely so `runner.ts` can drive it — prep, the
 * content-addressed cache and artifact writing all come for free. It is
 * deliberately **not** in `adapters/registry.ts` and so cannot be reached by
 * `bench run`: `id: "anthropic-blind"` exists only so `bench blind-check` can
 * find it, and it must stay a distinct id from the registered
 * `anthropic-vision` (`adapters/anthropic-vision.ts`) — a future re-run of
 * the anchoring check has to ask the question fresh, not read back a run
 * `bench report` already scored.
 *
 * The point of this pass is to ask Claude the same question the gold
 * transcription asked, with the gold answer withheld. It therefore gets the
 * identical prompt the OpenAI pass gets — if the two passes differed in
 * prompt, the agreement gap between them would measure the prompt, not the
 * family.
 */

import {
	callAnthropicExtraction,
	imageBlock,
	isSupportedImageMime,
	type MessageCreateFn,
	realMessageCreate,
} from "../adapters/anthropic-client";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "../adapters/types";
import type { PreparedInput } from "../prep";
import { extractRequestText } from "../prompt";

export const ANTHROPIC_BLIND_VERSION = "v1";

export function createAnthropicBlindAdapter(
	messageCreate: MessageCreateFn = realMessageCreate,
): ExtractionAdapter {
	return {
		id: "anthropic-blind",
		version: ANTHROPIC_BLIND_VERSION,
		pipeline:
			"the receipt image to an Anthropic vision model for an unanchored transcription pass",
		requiredEnv: ["ANTHROPIC_API_KEY"],
		discountConvention: "gross-and-discount",
		accepts(input: PreparedInput): boolean {
			return input.kind === "image" && isSupportedImageMime(input.mime);
		},
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			if (input.kind !== "image" || !isSupportedImageMime(input.mime)) {
				throw new Error(
					`anthropic-blind: cannot transcribe a "${input.kind}" input of type "${input.kind === "image" ? input.mime : "n/a"}" — call accepts() first`,
				);
			}
			return callAnthropicExtraction(
				messageCreate,
				config.model,
				requirePrompt(config, "anthropic-blind"),
				[
					{ type: "text", text: extractRequestText() },
					imageBlock(input.bytes, input.mime),
				],
			);
		},
	};
}
