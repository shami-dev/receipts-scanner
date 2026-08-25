/**
 * The one place that talks to the Anthropic Messages API. It exists for the
 * blind transcription check and is deliberately **not** in
 * `adapters/registry.ts`: `chore/bench-blind-transcription-check` measures
 * how far the gold labels are anchored to Claude, and shipping a scoreable
 * `anthropic-vision` config here would let a cross-vendor comparison run
 * before the number that is supposed to gate it exists.
 * `feat/bench-adapters-frontier` promotes this into a registered adapter
 * with pricing and the paired bootstrap; until then the only thing that can
 * call it is `bench blind-check`.
 *
 * Structured output is a single-tool `tool_choice`, which is Anthropic's
 * equivalent of OpenAI's strict mode: the model answers by calling the tool,
 * and the tool's `input_schema` is the JSON Schema of the same
 * `.nullable()`-everywhere wire schema `openai-schema.ts` already defines.
 * That schema is provider-neutral despite its filename — it mirrors
 * `canonicalReceiptSchema` for any provider that requires every property
 * present, which both of these do.
 *
 * `messageCreate` is injectable so tests never need `ANTHROPIC_API_KEY` or a
 * network call — same DI shape as `openai-client.ts`.
 *
 * No `temperature` is sent. Sampling parameters are removed on the current
 * Claude models (Opus 4.6 and later reject `temperature` with a 400), and
 * OpenAI's reasoning-era models reject anything but their default too — so
 * pinning it on the one pass that still accepts it would make that pass the
 * odd one out rather than the rigorous one. Every blind pass therefore runs
 * at its provider default, and `results/anchoring.md` records that the
 * run-to-run spread is unmeasured.
 */

import Anthropic from "@anthropic-ai/sdk";
import type {
	ContentBlockParam,
	Message,
	MessageCreateParamsNonStreaming,
	Tool,
} from "@anthropic-ai/sdk/resources/messages";
import { z } from "zod";
import {
	mapOpenAiReceipt,
	openaiReceiptSchema,
} from "../adapters/openai-schema";
import type { AdapterResult } from "../adapters/types";
import { costUsdFor, loadPricing, type PricingTable } from "../pricing";

/** Returns the created message. Thrown errors are caught and classified by `callBlindTranscription`. */
export type MessageCreateFn = (
	params: MessageCreateParamsNonStreaming,
) => Promise<Message>;

/**
 * Generous enough that a 23-line receipt cannot be truncated mid-JSON — a
 * truncated tool call is scored as a hard failure, and paying for one twice
 * costs more than the headroom does.
 */
const MAX_TOKENS = 16_000;

const TOOL_NAME = "record_receipt";

let sharedClient: Anthropic | undefined;

function getClient(): Anthropic {
	sharedClient ??= new Anthropic();
	return sharedClient;
}

/** Reads `ANTHROPIC_API_KEY` from the environment via the SDK's default behavior. */
export const realMessageCreate: MessageCreateFn = (params) =>
	getClient().messages.create(params);

/** Anthropic accepts a narrower set of image types than `prep.ts` can emit. */
const SUPPORTED_IMAGE_MIMES = [
	"image/jpeg",
	"image/png",
	"image/gif",
	"image/webp",
] as const;

type SupportedImageMime = (typeof SUPPORTED_IMAGE_MIMES)[number];

export function isSupportedImageMime(mime: string): mime is SupportedImageMime {
	return (SUPPORTED_IMAGE_MIMES as readonly string[]).includes(mime);
}

export function imageBlock(
	bytes: Uint8Array,
	mime: SupportedImageMime,
): ContentBlockParam {
	return {
		type: "image",
		source: {
			type: "base64",
			media_type: mime,
			data: Buffer.from(bytes).toString("base64"),
		},
	};
}

export function receiptTool(): Tool[] {
	return [
		{
			name: TOOL_NAME,
			description:
				"Record the transcribed receipt. Call this exactly once, with every field you read.",
			input_schema: z.toJSONSchema(openaiReceiptSchema, {
				io: "input",
			}) as Tool.InputSchema,
		},
	];
}

/**
 * Observed on `claude-opus-5`, on 5 of 12 receipts in the first real run: the
 * tool is sometimes called with the receipt nested one level deeper, as
 * `{ input: { store, items, ... } }`, rather than as the schema's own top
 * level. Both shapes are the same transcription — the difference is in how
 * the call was framed, not in what was read — so unwrapping a lone wrapper
 * key recovers a valid extraction instead of recording a hard failure that
 * would silently drop that receipt from the sample. Anything else is left
 * exactly as returned and fails schema validation as it should.
 */
export function unwrapToolInput(input: unknown): unknown {
	if (typeof input !== "object" || input === null) return input;
	const keys = Object.keys(input);
	const only = keys[0];
	if (keys.length !== 1 || only === undefined) return input;
	if (only !== "input" && only !== "receipt") return input;
	const inner = (input as Record<string, unknown>)[only];
	return typeof inner === "object" && inner !== null ? inner : input;
}

/**
 * Calls the model, classifies whatever comes back, and always returns —
 * never throws, for the same reason `callExtraction` doesn't: a hard failure
 * is data about the model, not an exception for the caller to handle.
 */
export async function callBlindTranscription(
	messageCreate: MessageCreateFn,
	model: string,
	systemPrompt: string,
	content: ContentBlockParam[],
	pricing: PricingTable = loadPricing(),
): Promise<AdapterResult> {
	const start = Date.now();
	let message: Message;
	try {
		message = await messageCreate({
			model,
			max_tokens: MAX_TOKENS,
			system: systemPrompt,
			messages: [{ role: "user", content }],
			tools: receiptTool(),
			tool_choice: { type: "tool", name: TOOL_NAME },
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

	const usage = message.usage
		? {
				inputTokens: message.usage.input_tokens,
				outputTokens: message.usage.output_tokens,
				costUsd: costUsdFor(
					pricing,
					model,
					message.usage.input_tokens,
					message.usage.output_tokens,
				),
			}
		: undefined;

	if (message.stop_reason === "refusal") {
		return {
			raw: message,
			receipt: null,
			failure: { kind: "refusal", message: "model refused the request" },
			usage,
			latencyMs,
		};
	}

	const toolUse = message.content.find(
		(block) => block.type === "tool_use" && block.name === TOOL_NAME,
	);
	if (!toolUse || toolUse.type !== "tool_use") {
		return {
			raw: message,
			receipt: null,
			failure: {
				kind: "invalid-json",
				message:
					message.stop_reason === "max_tokens"
						? "hit max_tokens before completing the tool call"
						: `no ${TOOL_NAME} tool call in the response`,
			},
			usage,
			latencyMs,
		};
	}

	try {
		const receipt = mapOpenAiReceipt(unwrapToolInput(toolUse.input));
		return { raw: message, receipt, usage, latencyMs };
	} catch (error) {
		const message_ =
			error instanceof z.ZodError ? error.message : String(error);
		return {
			raw: message,
			receipt: null,
			failure: { kind: "schema", message: message_ },
			usage,
			latencyMs,
		};
	}
}
