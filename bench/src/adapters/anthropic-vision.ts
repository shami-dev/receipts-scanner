/**
 * Reads a prepared image with an Anthropic model — the registered sibling of
 * `blind/anthropic-blind.ts`, now that `chore/bench-blind-transcription-check`
 * measured the anchoring exposure at 0.0% (`bench/results/anchoring.md`) and
 * cleared this adapter to run in a scoreable cross-vendor comparison. Same
 * shape as `openai-vision.ts` — a factory over an injectable client call, the
 * model is a `RunConfig` field rather than hardcoded here.
 */

import type { PreparedInput } from "../prep";
import { extractRequestText } from "../prompt";
import {
	callAnthropicExtraction,
	imageBlock,
	isSupportedImageMime,
	type MessageCreateFn,
	realMessageCreate,
} from "./anthropic-client";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "./types";

export const ANTHROPIC_VISION_VERSION = "v1";

export function createAnthropicVisionAdapter(
	messageCreate: MessageCreateFn = realMessageCreate,
): ExtractionAdapter {
	return {
		id: "anthropic-vision",
		version: ANTHROPIC_VISION_VERSION,
		pipeline:
			"the receipt image itself to an Anthropic vision model, tool-use schema",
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
					`anthropic-vision: cannot extract from a "${input.kind}" input of type "${input.kind === "image" ? input.mime : "n/a"}" — call accepts() first`,
				);
			}
			return callAnthropicExtraction(
				messageCreate,
				config.model,
				requirePrompt(config, "anthropic-vision"),
				[
					{ type: "text", text: extractRequestText() },
					imageBlock(input.bytes, input.mime),
				],
			);
		},
	};
}
