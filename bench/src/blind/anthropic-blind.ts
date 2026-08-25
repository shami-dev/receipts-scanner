/**
 * The Claude half of the blind transcription check, shaped as an
 * `ExtractionAdapter` purely so `runner.ts` can drive it — prep, the
 * content-addressed cache and artifact writing all come for free. It is not
 * in `adapters/registry.ts` and so cannot be reached by `bench run`; see
 * `anthropic-client.ts` for why that separation is deliberate.
 *
 * The point of this pass is to ask Claude the same question the gold
 * transcription asked, with the gold answer withheld. It therefore gets the
 * identical prompt the OpenAI pass gets — if the two passes differed in
 * prompt, the agreement gap between them would measure the prompt, not the
 * family.
 */

import type {
	AdapterResult,
	ExtractionAdapter,
	RunConfig,
} from "../adapters/types";
import type { PreparedInput } from "../prep";
import {
	callBlindTranscription,
	imageBlock,
	isSupportedImageMime,
	type MessageCreateFn,
	realMessageCreate,
} from "./anthropic-client";

export const ANTHROPIC_BLIND_VERSION = "v1";

export function createAnthropicBlindAdapter(
	messageCreate: MessageCreateFn = realMessageCreate,
): ExtractionAdapter {
	return {
		id: "anthropic-blind",
		version: ANTHROPIC_BLIND_VERSION,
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
			return callBlindTranscription(
				messageCreate,
				config.model,
				config.prompt,
				[
					{ type: "text", text: "Extract this receipt." },
					imageBlock(input.bytes, input.mime),
				],
			);
		},
	};
}
