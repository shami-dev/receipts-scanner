/**
 * The one place that talks to Azure AI Document Intelligence. Same DI shape
 * as `openai-client.ts`/`anthropic-client.ts`/`gemini-client.ts`: `analyze`
 * is injectable, so adapter and mapper tests never need an Azure resource or
 * a network call.
 *
 * Two things differ from the LLM clients, both structural rather than
 * incidental:
 *
 * - **There is no prompt.** `prebuilt-receipt` has a fixed output schema and
 *   takes no instructions, so nothing about this call can be tuned except the
 *   mapper. The adapter declares `usesPrompt: false` and the manifest records
 *   no prompt hash.
 * - **Billing is per page, not per token.** `usage.pages` is read from the
 *   analyze result's own `pages` array rather than assumed to be 1 — a
 *   multi-page PDF receipt bills as several.
 *
 * The API version is carried in the config's model string
 * (`prebuilt-receipt@2024-11-30`) because it, not the model id, is what pins
 * this service's behaviour: `prebuilt-receipt` alone re-points as new API
 * versions ship, which is the same reproducibility problem a floating LLM
 * alias has.
 */

import createClient, {
	type AnalyzeOperationOutput,
	type AnalyzeResultOutput,
	getLongRunningPoller,
	isUnexpected,
} from "@azure-rest/ai-document-intelligence";
import { z } from "zod";
import { costUsdForPages, loadPricing, type PricingTable } from "../pricing";
import { mapAzureReceipt } from "./azure-map";
import type { AdapterResult } from "./types";

export type AnalyzeParams = {
	modelId: string;
	apiVersion: string;
	bytes: Uint8Array;
};

/** Returns the raw analyze result. Thrown errors are caught and classified by `callAzureExtraction`. */
export type AnalyzeFn = (params: AnalyzeParams) => Promise<AnalyzeResultOutput>;

export const AZURE_ENDPOINT_ENV = "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT";
export const AZURE_KEY_ENV = "AZURE_DOCUMENT_INTELLIGENCE_KEY";

/** `<modelId>@<apiVersion>`, e.g. `prebuilt-receipt@2024-11-30`. */
const MODEL_PATTERN = /^([A-Za-z0-9][\w.-]*)@(\d{4}-\d{2}-\d{2})$/;

export function parseAzureModel(model: string): {
	modelId: string;
	apiVersion: string;
} {
	const match = MODEL_PATTERN.exec(model);
	if (!match) {
		throw new Error(
			`azure-doc-intelligence model must be "<modelId>@<apiVersion>", e.g. "prebuilt-receipt@2024-11-30", got "${model}"`,
		);
	}
	return { modelId: match[1], apiVersion: match[2] };
}

/** One client per API version — the version is a client-construction option, not a per-request one. */
const clientsByApiVersion = new Map<string, ReturnType<typeof createClient>>();

function getClient(apiVersion: string): ReturnType<typeof createClient> {
	const existing = clientsByApiVersion.get(apiVersion);
	if (existing) return existing;
	const endpoint = process.env[AZURE_ENDPOINT_ENV];
	const key = process.env[AZURE_KEY_ENV];
	if (!endpoint || !key) {
		throw new Error(`${AZURE_ENDPOINT_ENV} and ${AZURE_KEY_ENV} must be set`);
	}
	const client = createClient(endpoint, { key }, { apiVersion });
	clientsByApiVersion.set(apiVersion, client);
	return client;
}

/** Reads the endpoint and key from the environment. */
export const realAnalyze: AnalyzeFn = async ({
	modelId,
	apiVersion,
	bytes,
}) => {
	const client = getClient(apiVersion);
	const initialResponse = await client
		.path("/documentModels/{modelId}:analyze", modelId)
		.post({
			contentType: "application/json",
			body: { base64Source: Buffer.from(bytes).toString("base64") },
		});
	if (isUnexpected(initialResponse)) {
		throw new Error(
			`${initialResponse.body.error.code}: ${initialResponse.body.error.message}`,
		);
	}
	const poller = getLongRunningPoller(client, initialResponse);
	const operation = (await poller.pollUntilDone())
		.body as AnalyzeOperationOutput;
	if (operation.status !== "succeeded" || !operation.analyzeResult) {
		throw new Error(
			`analyze operation ${operation.status}${operation.error ? `: ${operation.error.message}` : ""}`,
		);
	}
	return operation.analyzeResult;
};

/**
 * Calls the service, classifies whatever comes back, and always returns —
 * never throws, the same contract every other client in `adapters/` honours.
 * A mapper that cannot produce a valid `CanonicalReceipt` is a `schema`
 * failure, the same verdict a model's malformed JSON earns: in both cases the
 * tool did not deliver a usable extraction.
 */
export async function callAzureExtraction(
	analyze: AnalyzeFn,
	model: string,
	bytes: Uint8Array,
	pricing: PricingTable = loadPricing(),
): Promise<AdapterResult> {
	const start = Date.now();
	let result: AnalyzeResultOutput;
	try {
		const { modelId, apiVersion } = parseAzureModel(model);
		result = await analyze({ modelId, apiVersion, bytes });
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

	const pages = result.pages?.length;
	const usage = {
		pages,
		costUsd: costUsdForPages(pricing, model, pages),
	};

	try {
		return { raw: result, receipt: mapAzureReceipt(result), usage, latencyMs };
	} catch (error) {
		const message = error instanceof z.ZodError ? error.message : String(error);
		return {
			raw: result,
			receipt: null,
			failure: { kind: "schema", message },
			usage,
			latencyMs,
		};
	}
}
