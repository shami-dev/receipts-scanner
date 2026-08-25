/**
 * Azure AI Document Intelligence's `prebuilt-receipt` model, the first of the
 * two purpose-built doc parsers in this bench. Structurally different from
 * every adapter before it in three ways the report has to state rather than
 * hide:
 *
 * - **No prompt.** Fixed output schema, no instructions — `usesPrompt: false`.
 *   The variable under test here is `azure-map.ts`, not a prompt file.
 * - **Net-only discounts.** One price per line, so `grossPriceCents` and
 *   `discountCents` are not-attempted by convention rather than scored.
 * - **A narrower schema.** No per-line VAT, shelf section, EAN or
 *   receipt-level discount at all; those are `notAttemptedFields`, kept out
 *   of the accuracy denominator instead of counted wrong.
 *
 * Accepts images and PDFs alike — the service reads both natively, so a PDF
 * needs no rendering step and `prep.ts`'s text-layer probe is irrelevant
 * here.
 */

import type { PreparedInput } from "../prep";
import {
	type AnalyzeFn,
	AZURE_ENDPOINT_ENV,
	AZURE_KEY_ENV,
	callAzureExtraction,
	realAnalyze,
} from "./azure-client";
import { AZURE_MAP_VERSION } from "./azure-map";
import { DOC_PARSER_NOT_ATTEMPTED } from "./doc-parser";
import type { AdapterResult, ExtractionAdapter, RunConfig } from "./types";

/** Bumped with the mapper, which is this adapter's only tunable part. */
export const AZURE_DOC_INTELLIGENCE_VERSION = `v1+map-${AZURE_MAP_VERSION}`;

export function createAzureDocIntelligenceAdapter(
	analyze: AnalyzeFn = realAnalyze,
): ExtractionAdapter {
	return {
		id: "azure-doc-intelligence",
		version: AZURE_DOC_INTELLIGENCE_VERSION,
		pipeline:
			"the receipt image to Azure Document Intelligence's fixed `prebuilt-receipt` schema, no prompt and no model of ours",
		requiredEnv: [AZURE_ENDPOINT_ENV, AZURE_KEY_ENV],
		discountConvention: "net-only",
		// `TransactionTime` is a field of its own here, so a receipt whose
		// printed time this service misses is a real miss, not a convention gap.
		dateGranularity: "second",
		notAttemptedFields: DOC_PARSER_NOT_ATTEMPTED,
		usesPrompt: false,
		unpinnedReason(model: string): string | null {
			return /@\d{4}-\d{2}-\d{2}$/.test(model)
				? null
				: `"${model}" pins no API version — Document Intelligence versions its behaviour by API version, so write it as "<modelId>@<apiVersion>" (e.g. "prebuilt-receipt@2024-11-30")`;
		},
		// Every input `prep.ts` can emit is an image or a PDF, and the service
		// reads both — a PDF is sent as the file, never as its probed text
		// layer, because the layout is half of what the model uses.
		accepts(_input: PreparedInput): boolean {
			return true;
		},
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			return callAzureExtraction(analyze, config.model, input.bytes);
		},
	};
}
