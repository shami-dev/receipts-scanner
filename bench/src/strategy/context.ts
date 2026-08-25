/**
 * What a strategy is given: the adapter it drives, the base run config, and
 * one function that performs a single extraction attempt.
 *
 * `attempt` is the whole seam. It is bound to one receipt and one prep by
 * `run.ts`, so a strategy cannot accidentally change the input under test
 * between rounds — the only things it is allowed to vary are the adapter and
 * the `RunConfig` (model and prompt). That is also what makes every strategy
 * testable with no network and no corpus: a test passes a fake `attempt` that
 * returns canned results in order.
 */

import type {
	AdapterResult,
	ExtractionAdapter,
	RunConfig,
} from "../adapters/types";

export type AttemptOutcome =
	| { status: "extracted"; result: AdapterResult }
	| { status: "skipped"; reason: string };

export type Attempt = (
	adapter: ExtractionAdapter,
	config: RunConfig,
) => Promise<AttemptOutcome>;

export type StrategyContext = {
	primary: ExtractionAdapter;
	/** The shared extraction prompt and the primary model — the config a `single` run would have used. */
	baseConfig: RunConfig;
	attempt: Attempt;
};

/**
 * A round's config: same model, different instructions. `promptHash` is
 * `null` because the composed text is per-receipt and hashing it would put a
 * hash of real receipt content into a manifest — the *template* hash is what
 * `run.ts` records instead.
 */
export function withPrompt(config: RunConfig, prompt: string): RunConfig {
	return { ...config, prompt, promptHash: null };
}
