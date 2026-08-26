/**
 * Reads a PDF's embedded text layer with a cheap text-only model, rather
 * than rendering the page and paying vision prices for it — a text layer is
 * strictly more information than a raster of the same page, at near-zero
 * cost (bench plan: "the a-priori branch" the routing PR later has to
 * confirm rather than assume).
 *
 * Only accepts a `PreparedInput` `prep.ts` has already probed a usable text
 * layer out of; a scanned PDF with no text layer is not this adapter's
 * problem (`accepts()` returns false and the runner skips it).
 */

import type { PreparedInput } from "../prep";
import {
	callExtraction,
	type ResponsesParseFn,
	realResponsesParse,
} from "./openai-client";
import {
	type AdapterResult,
	type ExtractionAdapter,
	type RunConfig,
	requirePrompt,
} from "./types";

export const PDF_TEXT_VERSION = "v2";

export function createPdfTextAdapter(
	responsesParse: ResponsesParseFn = realResponsesParse,
): ExtractionAdapter {
	return {
		id: "pdf-text",
		version: PDF_TEXT_VERSION,
		pipeline:
			"`pdftotext` extracts the PDF's embedded text layer; the named model only structures that text and never sees a pixel",
		requiredEnv: ["OPENAI_API_KEY"],
		discountConvention: "gross-and-discount",
		accepts(input: PreparedInput): boolean {
			return input.kind === "pdf" && input.textLayer !== undefined;
		},
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			if (input.kind !== "pdf" || input.textLayer === undefined) {
				throw new Error(
					"pdf-text: input has no probed text layer — call accepts() first",
				);
			}
			return callExtraction(
				responsesParse,
				config.model,
				requirePrompt(config, "pdf-text"),
				[
					{
						type: "input_text",
						text: `Receipt text, extracted from the PDF's text layer (\`pdftotext -layout\`):\n\n${input.textLayer}`,
					},
				],
			);
		},
	};
}
