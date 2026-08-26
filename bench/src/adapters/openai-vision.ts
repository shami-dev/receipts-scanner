/**
 * Reads a prepared image with an OpenAI vision model. Accepts whatever
 * `prep.ts` handed it — `raw` or `downscale-fit` in this PR, `tiled`/
 * `cropped` in `feat/bench-prep-variants` — without caring which; the prep
 * name is part of the run config, not this adapter's business.
 *
 * `gpt-4o-2024-11-20` and `gpt-5.5` are two *configs* of this one adapter,
 * not two adapters — the model is a `RunConfig` field, not hardcoded here.
 *
 * A factory, not a singleton, so tests can inject a fake `responsesParse` and
 * never need `OPENAI_API_KEY` or a network call — same DI shape as
 * `decode-heic.ts`/`probe-pdf-text.ts`.
 */

import type { PreparedInput } from "../prep";
import {
	callExtraction,
	imageContent,
	type ResponsesParseFn,
	realResponsesParse,
} from "./openai-client";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "./types";

export const OPENAI_VISION_VERSION = "v3";

export function createOpenAiVisionAdapter(
	responsesParse: ResponsesParseFn = realResponsesParse,
): ExtractionAdapter {
	return {
		id: "openai-vision",
		version: OPENAI_VISION_VERSION,
		pipeline:
			"the receipt image itself to an OpenAI vision model, structured output",
		requiredEnv: ["OPENAI_API_KEY"],
		discountConvention: "gross-and-discount",
		accepts(input: PreparedInput): boolean {
			return input.kind === "image";
		},
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			if (input.kind !== "image") {
				throw new Error(
					`openai-vision: cannot extract from a "${input.kind}" input — call accepts() first`,
				);
			}
			return callExtraction(
				responsesParse,
				config.model,
				requirePrompt(config, "openai-vision"),
				[imageContent(input.bytes, input.mime, config.model)],
				undefined,
				config.reasoningEffort,
				config.verbosity,
			);
		},
	};
}
