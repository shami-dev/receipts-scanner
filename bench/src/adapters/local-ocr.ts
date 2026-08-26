/**
 * Reads a prepared image via local OCR (`tesseract`, see `tesseract.ts`)
 * instead of a vision model — the zero-marginal-cost floor the bench plan
 * asks for. The OCR step is free and local; the recognized text still goes
 * to a cheap text-only model for structuring, the same text-instead-of-image
 * shape `pdf-text.ts` uses for a PDF's text layer.
 *
 * Accepts whatever prep handed it (`raw` or `downscale-fit`) without caring
 * which, same as `openai-vision`. A factory, not a singleton, so tests can
 * inject both a fake `responsesParse` and a fake `TesseractRunner` and never
 * need `OPENAI_API_KEY`, `tesseract`, or a network call.
 */

import type { PreparedInput } from "../prep";
import {
	callExtraction,
	type ResponsesParseFn,
	realResponsesParse,
} from "./openai-client";
import { ocrImage, TESSERACT_VERSION, type TesseractRunner } from "./tesseract";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "./types";

export const LOCAL_OCR_VERSION = `v2+ocr-${TESSERACT_VERSION}`;

export function createLocalOcrAdapter(
	responsesParse: ResponsesParseFn = realResponsesParse,
	runTesseract?: TesseractRunner,
): ExtractionAdapter {
	return {
		id: "local-ocr",
		version: LOCAL_OCR_VERSION,
		pipeline:
			"the local `tesseract` CLI reads the image; the named model only structures the recognized text and never sees a pixel",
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
					`local-ocr: cannot extract from a "${input.kind}" input — call accepts() first`,
				);
			}
			const text = ocrImage(input.bytes, input.mime, runTesseract);
			return callExtraction(
				responsesParse,
				config.model,
				requirePrompt(config, "local-ocr"),
				[
					{
						type: "input_text",
						text: `Receipt text, extracted via local OCR (tesseract, Portuguese language data):\n\n${text}`,
					},
				],
			);
		},
	};
}
