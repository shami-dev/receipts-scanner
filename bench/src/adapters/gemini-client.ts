/**
 * The one place that talks to the Gemini API. Structured output is requested
 * via `responseJsonSchema` rather than Gemini's own `Schema` type (a
 * narrower OpenAPI 3.0 subset) — `responseJsonSchema` accepts standard JSON
 * Schema, including the `anyOf` shape `z.toJSONSchema` emits for a
 * `.nullable()` field, so the same wire schema `openai-schema.ts` already
 * defines for any provider that requires every property present works here
 * unchanged.
 *
 * `generateContent` is injectable so adapter tests never need
 * `GEMINI_API_KEY` or a network call — same DI shape as
 * `openai-client.ts`/`anthropic-client.ts`.
 *
 * No `temperature` is sent, for the same reason as the other two clients:
 * every provider in this bench runs at its default so no single pass is the
 * odd one out, and run-to-run spread is read from `--repeat`, not assumed
 * away.
 */

import type { Content, GenerateContentResponse, Part } from "@google/genai";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { costUsdFor, loadPricing, type PricingTable } from "../pricing";
import { extractRequestText } from "../prompt";
import { mapOpenAiReceipt, openaiReceiptSchema } from "./openai-schema";
import type { AdapterResult } from "./types";

export type GenerateContentParams = {
	model: string;
	systemInstruction: string;
	contents: Content[];
};

/** Returns the raw response. Thrown errors are caught and classified by `callGeminiExtraction`. */
export type GenerateContentFn = (
	params: GenerateContentParams,
) => Promise<GenerateContentResponse>;

let sharedClient: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
	sharedClient ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
	return sharedClient;
}

const RESPONSE_SCHEMA = z.toJSONSchema(openaiReceiptSchema, { io: "input" });

/** Reads `GEMINI_API_KEY` from the environment. */
export const realGenerateContent: GenerateContentFn = ({
	model,
	systemInstruction,
	contents,
}) =>
	getClient().models.generateContent({
		model,
		contents,
		config: {
			systemInstruction,
			responseMimeType: "application/json",
			responseJsonSchema: RESPONSE_SCHEMA,
		},
	});

export function imagePart(bytes: Uint8Array, mime: string): Part {
	return {
		inlineData: { mimeType: mime, data: Buffer.from(bytes).toString("base64") },
	};
}

const REFUSAL_FINISH_REASONS = new Set([
	"SAFETY",
	"PROHIBITED_CONTENT",
	"BLOCKLIST",
]);

/**
 * Calls the model, classifies whatever comes back, and always returns —
 * never throws, same contract as `callExtraction`/`callAnthropicExtraction`.
 */
export async function callGeminiExtraction(
	generateContent: GenerateContentFn,
	model: string,
	systemPrompt: string,
	parts: Part[],
	pricing: PricingTable = loadPricing(),
): Promise<AdapterResult> {
	const start = Date.now();
	let response: GenerateContentResponse;
	try {
		response = await generateContent({
			model,
			systemInstruction: systemPrompt,
			contents: [
				{
					role: "user",
					parts: [{ text: extractRequestText() }, ...parts],
				},
			],
		});
	} catch (error) {
		return {
			raw: { error: error instanceof Error ? error.message : String(error) },
			receipt: null,
			failure: {
				kind: "transport",
				message: error instanceof Error ? error.message : String(error),
			},
			latencyMs: Date.now() - start,
		};
	}
	const latencyMs = Date.now() - start;

	const usageMeta = response.usageMetadata;
	const usage = usageMeta
		? {
				inputTokens: usageMeta.promptTokenCount,
				outputTokens: usageMeta.candidatesTokenCount,
				costUsd: costUsdFor(
					pricing,
					model,
					usageMeta.promptTokenCount,
					usageMeta.candidatesTokenCount,
				),
			}
		: undefined;

	const finishReason = response.candidates?.[0]?.finishReason;
	if (finishReason && REFUSAL_FINISH_REASONS.has(finishReason)) {
		return {
			raw: response,
			receipt: null,
			failure: { kind: "refusal", message: `finishReason ${finishReason}` },
			usage,
			latencyMs,
		};
	}
	if (finishReason === "MAX_TOKENS") {
		return {
			raw: response,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message: "hit max output tokens before completing the response",
			},
			usage,
			latencyMs,
		};
	}

	const text = response.text;
	if (!text) {
		return {
			raw: response,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message: "model returned no text content",
			},
			usage,
			latencyMs,
		};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return {
			raw: response,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message: error instanceof Error ? error.message : String(error),
			},
			usage,
			latencyMs,
		};
	}

	try {
		const receipt = mapOpenAiReceipt(parsed);
		return { raw: response, receipt, usage, latencyMs };
	} catch (error) {
		const message = error instanceof z.ZodError ? error.message : String(error);
		return {
			raw: response,
			receipt: null,
			failure: { kind: "schema", message },
			usage,
			latencyMs,
		};
	}
}
