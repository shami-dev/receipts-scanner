/**
 * The adapter seam: every extraction tool under evaluation (OpenAI, later
 * Anthropic/Gemini/doc-parsers/local OCR) implements `ExtractionAdapter` and
 * is looked up by `id` from `registry.ts`. A **config** is
 * `(adapter, model, prep)` — `gpt-4o-2024-11-20` and `gpt-5.5` are two
 * configs of one `openai-vision` adapter, not two adapters.
 *
 * `raw` here is kept even on success: a scorer bug should be re-runnable
 * against the stored response for free, without re-billing the provider.
 */

import type { PreparedInput } from "../prep";
import type { CanonicalReceipt } from "../schema";
import type { DiscountConvention, ScoredField } from "../score/fields";

export type HardFailureKind =
	| "transport"
	| "invalid-json"
	| "schema"
	| "refusal";

export type AdapterUsage = {
	inputTokens?: number;
	outputTokens?: number;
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
	/** Full prompt text (already loaded from bench/prompts/) — the adapter does not read the filesystem itself. */
	prompt: string;
	promptHash: string;
};

export interface ExtractionAdapter {
	/** Stable id used in `--config <id>:<model>` and the registry lookup — e.g. "openai-vision". */
	id: string;
	/** Bump on any prompt-independent code change (mapper, call shape) — recorded in the manifest. */
	version: string;
	/** Environment variables this adapter needs. Absent ones cause the run to be skipped with a recorded reason. */
	requiredEnv: readonly string[];
	discountConvention: DiscountConvention;
	/** Fields this adapter's schema cannot express at all, regardless of receipt — passed through to scoring as not-attempted. */
	notAttemptedFields?: readonly ScoredField[];
	accepts(input: PreparedInput): boolean;
	extract(input: PreparedInput, config: RunConfig): Promise<AdapterResult>;
}
