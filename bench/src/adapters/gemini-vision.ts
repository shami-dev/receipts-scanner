/**
 * Reads a prepared image with a Gemini model. Same shape as
 * `openai-vision.ts`/`anthropic-vision.ts` — a factory over an injectable
 * client call, the model is a `RunConfig` field rather than hardcoded here.
 * No mime restriction beyond "it's an image": Gemini's accepted image types
 * are a superset of what `prep.ts` can emit (jpeg/png after HEIC decode).
 */

import type { PreparedInput } from "../prep";
import {
	callGeminiExtraction,
	type GenerateContentFn,
	imagePart,
	realGenerateContent,
} from "./gemini-client";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "./types";

export const GEMINI_VISION_VERSION = "v1";

export function createGeminiVisionAdapter(
	generateContent: GenerateContentFn = realGenerateContent,
): ExtractionAdapter {
	return {
		id: "gemini-vision",
		version: GEMINI_VISION_VERSION,
		pipeline:
			"the receipt image itself to a Gemini vision model, responseJsonSchema",
		requiredEnv: ["GEMINI_API_KEY"],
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
					`gemini-vision: cannot extract from a "${input.kind}" input — call accepts() first`,
				);
			}
			return callGeminiExtraction(
				generateContent,
				config.model,
				requirePrompt(config, "gemini-vision"),
				[imagePart(input.bytes, input.mime)],
			);
		},
	};
}
