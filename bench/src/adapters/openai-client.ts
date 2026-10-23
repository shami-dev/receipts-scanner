/**
 * The one place that actually talks to the OpenAI Responses API. Both
 * `openai-vision` and `pdf-text` differ only in what content they put in the
 * input message (an image vs. plain text) — everything about calling the
 * model, classifying failures, and turning usage into a cost is shared here.
 *
 * On the Responses API (not Chat Completions) because only its `ImageDetail`
 * type offers `detail: "original"`, which lifts the image pixel budget past
 * the 2048px/2,500-patch ceiling `"high"` imposes — see `bench/README.md`'s
 * "Untried lead" note. `imageContent` requests `"original"` for the models
 * that support it (the `gpt-5.4`/`5.5`/`5.6` families) and falls back to
 * `"auto"` for everything else (`gpt-4o` and earlier), since `"original"`
 * is only defined on the Responses API's `ImageDetail` type for those models.
 *
 * `responsesParse` is injectable so adapter tests never need `OPENAI_API_KEY`
 * or a network call — same shape as `decode-heic.ts`/`probe-pdf-text.ts`'s
 * runner injection.
 */

import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type {
	ParsedResponse,
	ResponseInputImage,
	ResponseInputItem,
	ResponseInputText,
} from "openai/resources/responses/responses";
import { z } from "zod";
import type { ReasoningEffort, Verbosity } from "../call-params";
import { costUsdFor, loadPricing, type PricingTable } from "../pricing";
import { extractRequestText } from "../prompt";
import {
	mapOpenAiReceipt,
	type OpenAiReceipt,
	openaiReceiptSchema,
} from "./openai-schema";
import type { AdapterResult } from "./types";

export type ResponseContentItem = ResponseInputText | ResponseInputImage;

export type ResponsesParseParams = {
	model: string;
	instructions: string;
	input: ResponseInputItem[];
	reasoningEffort?: ReasoningEffort;
	verbosity?: Verbosity;
};

/** Returns the parsed response. Thrown errors are caught and classified by `callExtraction`. */
export type ResponsesParseFn = (
	params: ResponsesParseParams,
) => Promise<ParsedResponse<OpenAiReceipt>>;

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

/**
 * `gpt-5.4`/`gpt-5.4-mini`/`gpt-5.4-nano`, `gpt-5.5`, and the `gpt-5.6-*`
 * family accept `detail: "original"` on the Responses API's `ImageDetail`
 * type; `gpt-4o` and earlier models do not define that value.
 */
export function supportsOriginalDetail(model: string): boolean {
	return /^gpt-5\.[456]/.test(model);
}

/**
 * OpenAI's reasoning-era models (`gpt-5*`, `o1`/`o3`/`o4`) accept
 * `reasoning.effort`; older chat models reject the param outright. Same
 * "send only where valid" shape as `acceptsTemperature`.
 */
export function supportsReasoningEffort(model: string): boolean {
	return /^(gpt-5|o[1-9])/.test(model);
}

/**
 * `text.verbosity` is documented alongside `reasoning.effort` as a
 * reasoning-era-only parameter. Gated on the same regex pending a narrower
 * confirmation from OpenAI's docs, since the SDK's own types don't restrict
 * it by model.
 */
export function supportsVerbosity(model: string): boolean {
	return /^(gpt-5|o[1-9])/.test(model);
}

let sharedClient: OpenAI | undefined;

function getClient(): OpenAI {
	sharedClient ??= new OpenAI();
	return sharedClient;
}

/** Reads `OPENAI_API_KEY` from the environment via the SDK's default behavior. */
export const realResponsesParse: ResponsesParseFn = (params) =>
	getClient().responses.parse({
		model: params.model,
		instructions: params.instructions,
		input: params.input,
		...(acceptsTemperature(params.model) ? { temperature: 0 } : {}),
		...(params.reasoningEffort && supportsReasoningEffort(params.model)
			? { reasoning: { effort: params.reasoningEffort } }
			: {}),
		text: {
			format: zodTextFormat(openaiReceiptSchema, "receipt"),
			...(params.verbosity && supportsVerbosity(params.model)
				? { verbosity: params.verbosity }
				: {}),
		},
	});

function textContent(text: string): ResponseInputText {
	return { type: "input_text", text };
}

export function imageContent(
	bytes: Uint8Array,
	mime: string,
	model: string,
): ResponseInputImage {
	const base64 = Buffer.from(bytes).toString("base64");
	return {
		type: "input_image",
		image_url: `data:${mime};base64,${base64}`,
		detail: supportsOriginalDetail(model) ? "original" : "auto",
	};
}

/**
 * Calls the model, classifies whatever comes back, and always returns —
 * never throws. A hard failure (transport, invalid JSON, schema, refusal) is
 * data for the scorer, not an exception for the runner to catch.
 */
export async function callExtraction(
	responsesParse: ResponsesParseFn,
	model: string,
	systemPrompt: string,
	userContent: ResponseContentItem[],
	pricing: PricingTable = loadPricing(),
	reasoningEffort?: ReasoningEffort,
	verbosity?: Verbosity,
): Promise<AdapterResult> {
	const start = Date.now();
	let response: ParsedResponse<OpenAiReceipt>;
	try {
		response = await responsesParse({
			model,
			instructions: systemPrompt,
			input: [
				{
					role: "user",
					content: [textContent(extractRequestText()), ...userContent],
				},
			],
			reasoningEffort,
			verbosity,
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

	const usage = response.usage
		? {
				inputTokens: response.usage.input_tokens,
				outputTokens: response.usage.output_tokens,
				costUsd: costUsdFor(
					pricing,
					model,
					response.usage.input_tokens,
					response.usage.output_tokens,
				),
			}
		: undefined;

	const messageItem = response.output.find((item) => item.type === "message");
	if (!messageItem) {
		return {
			raw: response,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message: "no message in response output",
			},
			usage,
			latencyMs,
		};
	}
	const refusal = messageItem.content.find((part) => part.type === "refusal");
	if (refusal) {
		return {
			raw: response,
			receipt: null,
			failure: { kind: "refusal", message: refusal.refusal },
			usage,
			latencyMs,
		};
	}
	const parsed = response.output_parsed;
	if (parsed === null || parsed === undefined) {
		return {
			raw: response,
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
