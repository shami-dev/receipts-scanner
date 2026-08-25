/**
 * The one place that actually talks to the OpenAI chat completions API.
 * Both `openai-vision` and `pdf-text` differ only in what content they put
 * in the user message (an image vs. plain text) — everything about calling
 * the model, classifying failures, and turning usage into a cost is shared
 * here.
 *
 * `chatParse` is injectable so adapter tests never need `OPENAI_API_KEY` or
 * a network call — same shape as `decode-heic.ts`/`probe-pdf-text.ts`'s
 * runner injection.
 */

import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type {
	ChatCompletionContentPart,
	ChatCompletionMessageParam,
	ParsedChatCompletion,
} from "openai/resources/chat/completions";
import { z } from "zod";
import { costUsdFor, loadPricing, type PricingTable } from "../pricing";
import {
	mapOpenAiReceipt,
	type OpenAiReceipt,
	openaiReceiptSchema,
} from "./openai-schema";
import type { AdapterResult } from "./types";

export type ChatParseParams = {
	model: string;
	messages: ChatCompletionMessageParam[];
};

/** Returns the parsed chat completion. Thrown errors are caught and classified by `callExtraction`. */
export type ChatParseFn = (
	params: ChatParseParams,
) => Promise<ParsedChatCompletion<OpenAiReceipt>>;

/**
 * OpenAI's reasoning-era models (`gpt-5*`, `o1`/`o3`/`o4`) reject any
 * `temperature` other than the default 1 — a request pinning it to 0 fails
 * with a 400 rather than being ignored. Older chat models both accept it and
 * need it, since their default is also 1. So the bench sends `temperature: 0`
 * exactly where it is allowed, and records the concession where it is not:
 * a `gpt-5*` run is not temperature-pinned, and its run-to-run spread has to
 * be read from `--repeat`, not assumed away.
 */
export function acceptsTemperature(model: string): boolean {
	return !/^(gpt-5|o[1-9])/.test(model);
}

let sharedClient: OpenAI | undefined;

function getClient(): OpenAI {
	sharedClient ??= new OpenAI();
	return sharedClient;
}

/** Reads `OPENAI_API_KEY` from the environment via the SDK's default behavior. */
export const realChatParse: ChatParseFn = (params) =>
	getClient().chat.completions.parse({
		...params,
		...(acceptsTemperature(params.model) ? { temperature: 0 } : {}),
		response_format: zodResponseFormat(openaiReceiptSchema, "receipt"),
	});

function textContent(text: string): ChatCompletionContentPart {
	return { type: "text", text };
}

export function imageContent(
	bytes: Uint8Array,
	mime: string,
): ChatCompletionContentPart {
	const base64 = Buffer.from(bytes).toString("base64");
	return {
		type: "image_url",
		image_url: { url: `data:${mime};base64,${base64}` },
	};
}

/**
 * Calls the model, classifies whatever comes back, and always returns —
 * never throws. A hard failure (transport, invalid JSON, schema, refusal) is
 * data for the scorer, not an exception for the runner to catch.
 */
export async function callExtraction(
	chatParse: ChatParseFn,
	model: string,
	systemPrompt: string,
	userContent: ChatCompletionContentPart[],
	pricing: PricingTable = loadPricing(),
): Promise<AdapterResult> {
	const start = Date.now();
	let completion: ParsedChatCompletion<OpenAiReceipt>;
	try {
		completion = await chatParse({
			model,
			messages: [
				{ role: "system", content: systemPrompt },
				{
					role: "user",
					content: [textContent("Extract this receipt."), ...userContent],
				},
			],
		});
	} catch (error) {
		const latencyMs = Date.now() - start;
		if (error instanceof z.ZodError) {
			return {
				raw: { zodError: error.issues },
				receipt: null,
				failure: { kind: "schema", message: error.message },
				latencyMs,
			};
		}
		return {
			raw: { error: error instanceof Error ? error.message : String(error) },
			receipt: null,
			failure: {
				kind: "transport",
				message: error instanceof Error ? error.message : String(error),
			},
			latencyMs,
		};
	}
	const latencyMs = Date.now() - start;

	const usage = completion.usage
		? {
				inputTokens: completion.usage.prompt_tokens,
				outputTokens: completion.usage.completion_tokens,
				costUsd: costUsdFor(
					pricing,
					model,
					completion.usage.prompt_tokens,
					completion.usage.completion_tokens,
				),
			}
		: undefined;

	const choice = completion.choices[0];
	if (!choice) {
		return {
			raw: completion,
			receipt: null,
			failure: { kind: "invalid-json", message: "no choices in completion" },
			usage,
			latencyMs,
		};
	}
	if (choice.message.refusal) {
		return {
			raw: completion,
			receipt: null,
			failure: { kind: "refusal", message: choice.message.refusal },
			usage,
			latencyMs,
		};
	}
	const parsed = choice.message.parsed;
	if (parsed === null || parsed === undefined) {
		return {
			raw: completion,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message: "model returned no parseable content",
			},
			usage,
			latencyMs,
		};
	}

	try {
		const receipt = mapOpenAiReceipt(parsed);
		return { raw: completion, receipt, usage, latencyMs };
	} catch (error) {
		const message = error instanceof z.ZodError ? error.message : String(error);
		return {
			raw: completion,
			receipt: null,
			failure: { kind: "schema", message },
			usage,
			latencyMs,
		};
	}
}
