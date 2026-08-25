/**
 * The one place that talks to AWS Textract. `analyzeExpense` is injectable,
 * the same DI shape every other client in `adapters/` uses, so tests need no
 * AWS credentials and make no network call.
 *
 * Like Azure's, this service takes no prompt and bills per page: `usage.pages`
 * comes from the response's own `DocumentMetadata.Pages`, never assumed to be
 * 1.
 *
 * The synchronous `AnalyzeExpense` API caps a request at 10 MB, which the
 * corpus's 24 MP phone photos can exceed under `raw` prep — `aws-textract.ts`
 * declines those in `accepts()` so the runner records a skip with a reason,
 * rather than spending a call to earn a 400. This is the same shape of limit
 * as `anthropic-vision`'s 8000px ceiling, and `feat/bench-prep-variants` is
 * the real fix for both.
 */

import {
	AnalyzeExpenseCommand,
	type AnalyzeExpenseCommandOutput,
	TextractClient,
} from "@aws-sdk/client-textract";
import { z } from "zod";
import { costUsdForPages, loadPricing, type PricingTable } from "../pricing";
import { mapTextractReceipt } from "./textract-map";
import type { AdapterResult } from "./types";

/** Returns the raw response. Thrown errors are caught and classified by `callTextractExtraction`. */
export type AnalyzeExpenseFn = (
	bytes: Uint8Array,
) => Promise<AnalyzeExpenseCommandOutput>;

export const AWS_REGION_ENV = "AWS_REGION";
export const AWS_ACCESS_KEY_ID_ENV = "AWS_ACCESS_KEY_ID";
export const AWS_SECRET_ACCESS_KEY_ENV = "AWS_SECRET_ACCESS_KEY";

/** The synchronous API's documented request ceiling. */
export const TEXTRACT_MAX_BYTES = 10 * 1024 * 1024;

let sharedClient: TextractClient | undefined;

/** Credentials come from the standard AWS environment variables the SDK reads itself. */
export const realAnalyzeExpense: AnalyzeExpenseFn = async (bytes) => {
	sharedClient ??= new TextractClient({ region: process.env[AWS_REGION_ENV] });
	return sharedClient.send(
		new AnalyzeExpenseCommand({ Document: { Bytes: bytes } }),
	);
};

/**
 * Calls the service, classifies whatever comes back, and always returns —
 * never throws, the same contract every other client here honours.
 */
export async function callTextractExtraction(
	analyzeExpense: AnalyzeExpenseFn,
	model: string,
	bytes: Uint8Array,
	pricing: PricingTable = loadPricing(),
): Promise<AdapterResult> {
	const start = Date.now();
	let output: AnalyzeExpenseCommandOutput;
	try {
		output = await analyzeExpense(bytes);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return {
			raw: { error: message },
			receipt: null,
			failure: { kind: "transport", message },
			latencyMs: Date.now() - start,
		};
	}
	const latencyMs = Date.now() - start;

	const pages = output.DocumentMetadata?.Pages;
	const usage = { pages, costUsd: costUsdForPages(pricing, model, pages) };

	try {
		return {
			raw: output,
			receipt: mapTextractReceipt(output),
			usage,
			latencyMs,
		};
	} catch (error) {
		const message = error instanceof z.ZodError ? error.message : String(error);
		return {
			raw: output,
			receipt: null,
			failure: { kind: "schema", message },
			usage,
			latencyMs,
		};
	}
}
