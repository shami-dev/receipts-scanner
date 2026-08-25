/**
 * AWS Textract's `AnalyzeExpense`, the second purpose-built doc parser. Same
 * three structural asymmetries as `azure-doc-intelligence` — no prompt,
 * net-only discounts, a narrower schema — plus two of its own:
 *
 * - **Nothing about it can be pinned.** `AnalyzeExpense` exposes no model id
 *   and no API version; the service changes underneath you with no way to ask
 *   for yesterday's behaviour. So `unpinnedReason` always returns a reason and
 *   every run of this adapter needs `--allow-floating`, which is the honest
 *   record: this number is not reproducible in the way a pinned snapshot's is.
 * - **No time of day, and no unit.** `dateGranularity: "day"` bridges the
 *   first; `unit` joins the not-attempted set for the second.
 */

import type { PreparedInput } from "../prep";
import { DOC_PARSER_NOT_ATTEMPTED } from "./doc-parser";
import {
	type AnalyzeExpenseFn,
	AWS_ACCESS_KEY_ID_ENV,
	AWS_REGION_ENV,
	AWS_SECRET_ACCESS_KEY_ENV,
	callTextractExtraction,
	realAnalyzeExpense,
	TEXTRACT_MAX_BYTES,
} from "./textract-client";
import { TEXTRACT_MAP_VERSION } from "./textract-map";
import type { AdapterResult, ExtractionAdapter, RunConfig } from "./types";

/** Bumped with the mapper, which is this adapter's only tunable part. */
export const AWS_TEXTRACT_VERSION = `v1+map-${TEXTRACT_MAP_VERSION}`;

/** The only config this adapter has; it names the API, since there is no model to name. */
export const AWS_TEXTRACT_MODEL = "analyze-expense";

export function createAwsTextractAdapter(
	analyzeExpense: AnalyzeExpenseFn = realAnalyzeExpense,
): ExtractionAdapter {
	return {
		id: "aws-textract",
		version: AWS_TEXTRACT_VERSION,
		pipeline:
			"the receipt image to AWS Textract's fixed `AnalyzeExpense` schema, no prompt and no model of ours",
		requiredEnv: [
			AWS_REGION_ENV,
			AWS_ACCESS_KEY_ID_ENV,
			AWS_SECRET_ACCESS_KEY_ENV,
		],
		discountConvention: "net-only",
		dateGranularity: "day",
		notAttemptedFields: [...DOC_PARSER_NOT_ATTEMPTED, "unit"],
		usesPrompt: false,
		unpinnedReason(model: string): string | null {
			return `AnalyzeExpense exposes no model version to pin, so "${model}" is whatever the service does today — no run of this adapter is reproducible against a fixed version`;
		},
		accepts(input: PreparedInput): boolean {
			return input.bytes.byteLength <= TEXTRACT_MAX_BYTES;
		},
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			if (input.bytes.byteLength > TEXTRACT_MAX_BYTES) {
				throw new Error(
					`aws-textract: ${input.bytes.byteLength} bytes exceeds the ${TEXTRACT_MAX_BYTES}-byte synchronous limit — call accepts() first`,
				);
			}
			return callTextractExtraction(analyzeExpense, config.model, input.bytes);
		},
	};
}
