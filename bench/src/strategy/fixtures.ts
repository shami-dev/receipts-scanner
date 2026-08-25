/**
 * Test scaffolding for the strategy suites: a fake adapter, a scripted
 * `attempt`, and receipts that fail or pass the reconciliation oracles on
 * purpose.
 *
 * The scripted attempt is the whole reason these strategies are testable
 * without a network or a corpus: a strategy is a decision procedure over a
 * sequence of results, so a test hands it that sequence directly and asserts
 * on which one it kept, how many it asked for, and what it recorded.
 */

import type {
	AdapterResult,
	AdapterUsage,
	ExtractionAdapter,
	RunConfig,
} from "../adapters/types";
import type { CanonicalReceipt } from "../schema";
import { syntheticLine, syntheticReceipt } from "../score/fixtures";
import type { Attempt, AttemptOutcome, StrategyContext } from "./context";

export function fakeAdapter(
	overrides: Partial<ExtractionAdapter> = {},
): ExtractionAdapter {
	return {
		id: "fake",
		version: "v1",
		pipeline: "a fake adapter, for tests",
		requiredEnv: [],
		discountConvention: "gross-and-discount",
		accepts: () => true,
		extract: async () => ({ raw: {}, receipt: null, latencyMs: 1 }),
		...overrides,
	};
}

export const baseConfig: RunConfig = {
	model: "fake-model",
	prompt: "extract this receipt",
	promptHash: "abc123",
};

export function extracted(
	receipt: CanonicalReceipt | null,
	usage: AdapterUsage = { inputTokens: 100, outputTokens: 10, costUsd: 0.01 },
): AttemptOutcome {
	return {
		status: "extracted",
		result: {
			raw: { call: receipt === null ? "failed" : "ok" },
			receipt,
			...(receipt === null
				? { failure: { kind: "schema" as const, message: "nope" } }
				: {}),
			usage,
			latencyMs: 10,
		},
	};
}

export function skipped(reason = "not accepted"): AttemptOutcome {
	return { status: "skipped", reason };
}

export type ScriptedAttempt = {
	attempt: Attempt;
	/** Every call the strategy made, in order, with the adapter and prompt it used. */
	calls: { adapter: string; model: string; prompt: string | null }[];
};

/**
 * Replays `outcomes` in order. Running out is a test bug, not a scenario:
 * a strategy asking for more calls than the test scripted is exactly the
 * kind of extra spend these tests exist to pin down, so it throws.
 */
export function scriptAttempts(
	outcomes: readonly AttemptOutcome[],
): ScriptedAttempt {
	const calls: ScriptedAttempt["calls"] = [];
	let index = 0;
	const attempt: Attempt = async (adapter, config) => {
		calls.push({
			adapter: adapter.id,
			model: config.model,
			prompt: config.prompt,
		});
		const outcome = outcomes[index];
		if (!outcome) {
			throw new Error(
				`strategy asked for call ${index + 1}, but only ${outcomes.length} were scripted`,
			);
		}
		index += 1;
		return outcome;
	};
	return { attempt, calls };
}

export function context(
	attempt: Attempt,
	overrides: Partial<StrategyContext> = {},
): StrategyContext {
	return {
		primary: fakeAdapter(),
		baseConfig,
		attempt,
		...overrides,
	};
}

/** Lines sum to the total: every oracle passes. */
export function balancedReceipt(): CanonicalReceipt {
	return syntheticReceipt([
		syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		syntheticLine({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
	]);
}

/** The dropped-line shape: a total that is larger than the lines add up to. */
export function unbalancedReceipt(): CanonicalReceipt {
	return syntheticReceipt(
		[syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 })],
		{ totalPaidCents: 300 },
	);
}

/** Unbalanced on the total *and* on a printed savings figure — two failing oracles. */
export function doublyUnbalancedReceipt(): CanonicalReceipt {
	return syntheticReceipt(
		[syntheticLine({ rawName: "PRODUTO ALFA", grossPriceCents: 100 })],
		{ totalPaidCents: 300, totalSavingsCents: 50 },
	);
}

export function resultOf(outcome: AttemptOutcome): AdapterResult {
	if (outcome.status !== "extracted") {
		throw new Error("expected an extracted outcome");
	}
	return outcome.result;
}
