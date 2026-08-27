/**
 * The adapter seam: every extraction tool under evaluation (OpenAI,
 * Anthropic, Gemini, the Azure/AWS doc parsers, later local OCR) implements
 * `ExtractionAdapter` and is looked up by `id` from `registry.ts`. A
 * **config** is `(adapter, model, prep)` — `gpt-4o-2024-11-20` and `gpt-5.5`
 * are two configs of one `openai-vision` adapter, not two adapters.
 *
 * Adapters are not all the same shape, and the optional members below are
 * where the differences are declared rather than special-cased by callers: a
 * fixed-schema doc parser takes no prompt, cannot express some canonical
 * fields, and pins its version differently (or not at all).
 *
 * `raw` here is kept even on success: a scorer bug should be re-runnable
 * against the stored response for free, without re-billing the provider.
 */

import type { ReasoningEffort, Verbosity } from "../call-params";
import type { PreparedInput } from "../prep";
import type { CanonicalReceipt } from "../schema";
import type {
	DateGranularity,
	DiscountConvention,
	ScoredField,
} from "../score/fields";

export type HardFailureKind =
	| "transport"
	| "invalid-json"
	| "schema"
	| "refusal";

export type AdapterUsage = {
	inputTokens?: number;
	outputTokens?: number;
	/** Pages billed, for a doc parser priced per page rather than per token. */
	pages?: number;
	costUsd?: number;
};

export type AdapterResult = {
	/** Exactly what the provider returned, before any mapping — kept for replay and by-eye spot checks. */
	raw: unknown;
	/** null when the call transported an error, returned invalid JSON, failed schema validation, or was refused. */
	receipt: CanonicalReceipt | null;
	failure?: { kind: HardFailureKind; message: string };
	usage?: AdapterUsage;
	latencyMs: number;
};

export type RunConfig = {
	model: string;
	/**
	 * Full prompt text (already loaded from bench/prompts/) — the adapter does
	 * not read the filesystem itself. `null` for a promptless adapter
	 * (`usesPrompt: false`), whose behaviour no prompt can change.
	 */
	prompt: string | null;
	promptHash: string | null;
	/**
	 * OpenAI Responses API `reasoning.effort`, for a reasoning-era model.
	 * Unset means "don't send the param" — not "send the SDK default" — so a
	 * non-OpenAI adapter's config never has to know this field exists.
	 */
	reasoningEffort?: ReasoningEffort;
	/**
	 * OpenAI Responses API `text.verbosity`, for a reasoning-era model.
	 * `cli/run.ts`'s `--verbosity` flag defaults to `"low"` for a single-config
	 * run against a model `supportsVerbosity` — the bench opts into a lower
	 * baseline than the API's own default (`"medium"`) rather than leaving it
	 * unset there. Unset here for a non-OpenAI adapter or an OpenAI model
	 * outside that regex — including via a routed run, whose call site gates
	 * this axis (and `reasoningEffort`) on model support exactly the same way,
	 * so a `RouteTarget` naming an axis its model cannot take never reaches
	 * here set.
	 */
	verbosity?: Verbosity;
};

/**
 * A prompt-using adapter's guard against a promptless `RunConfig`. The null
 * case is unreachable through `cli/run.ts` (it loads the prompt for every
 * adapter with `usesPrompt` unset) — this turns a future miswiring into a
 * named error instead of a request sent with `null` instructions.
 */
export function requirePrompt(config: RunConfig, adapterId: string): string {
	if (config.prompt === null) {
		throw new Error(`${adapterId}: run config carries no prompt`);
	}
	return config.prompt;
}

export interface ExtractionAdapter {
	/** Stable id used in `--config <id>:<model>` and the registry lookup — e.g. "openai-vision". */
	id: string;
	/** Bump on any prompt-independent code change (mapper, call shape) — recorded in the manifest. */
	version: string;
	/**
	 * What this config actually is, end to end, in one line — printed in
	 * `results/routing.md` next to every config id.
	 *
	 * A config id reads `<adapter>:<model>:<prep>`, and for a composite
	 * adapter that is genuinely misleading: `local-ocr:gpt-4o-mini:raw` looks
	 * like a weak model doing vision when the model never sees a pixel, and
	 * the reader draws the wrong conclusion from a table it has no way to
	 * decode. Each adapter declares its own pipeline so the report reads it
	 * from the registry rather than from a hand-kept list that drifts.
	 */
	pipeline: string;
	/** Environment variables this adapter needs. Absent ones cause the run to be skipped with a recorded reason. */
	requiredEnv: readonly string[];
	discountConvention: DiscountConvention;
	/**
	 * How precise a `transactionDate` this adapter can return. A doc parser
	 * with a date field but no time field is `"day"`, and scoring then
	 * compares only the date half rather than marking every receipt wrong on
	 * a timestamp the tool never claimed to read. Defaults to `"second"`.
	 */
	dateGranularity?: DateGranularity;
	/** Fields this adapter's schema cannot express at all, regardless of receipt — passed through to scoring as not-attempted. */
	notAttemptedFields?: readonly ScoredField[];
	/**
	 * False for a fixed-schema doc parser, which takes no prompt at all: the
	 * *mapper* is the variable there, so the manifest records no prompt hash
	 * and the report prints `n/a` rather than a hash that changed nothing.
	 * Defaults to true.
	 */
	usesPrompt?: boolean;
	/**
	 * Why this model id is not reproducibly pinned, or `null` when it is.
	 * Defaults to the LLM snapshot-date rule in `floating-alias.ts`; an
	 * adapter whose service versions differently (Azure's dated API version)
	 * or not at all (Textract) overrides it.
	 */
	unpinnedReason?: (model: string) => string | null;
	accepts(input: PreparedInput): boolean;
	extract(input: PreparedInput, config: RunConfig): Promise<AdapterResult>;
}
