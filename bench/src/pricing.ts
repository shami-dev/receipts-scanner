/**
 * Per-model USD pricing, pinned in `bench/pricing.json` with a `retrievedAt`
 * date rather than looked up from a live API — clean-experiment rule #9
 * ("cost is a real measurement... each with a retrievedAt date"). A model
 * with no entry costs `undefined`, never a guess: `bench/README.md` and the
 * report both have to say "unknown" rather than silently print a wrong
 * number for a model nobody has priced yet.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

export type ModelPrice = { inputPerMTokUsd: number; outputPerMTokUsd: number };

export type PricingTable = {
	retrievedAt: string;
	source: string;
	models: Record<string, ModelPrice>;
};

export const PRICING_PATH = join(import.meta.dirname, "..", "pricing.json");

export function loadPricing(path: string = PRICING_PATH): PricingTable {
	return JSON.parse(readFileSync(path, "utf-8"));
}

/** `undefined` when the model has no pinned entry — never a fabricated cost. */
export function costUsdFor(
	pricing: PricingTable,
	model: string,
	inputTokens: number | undefined,
	outputTokens: number | undefined,
): number | undefined {
	const price = pricing.models[model];
	if (!price || inputTokens === undefined || outputTokens === undefined) {
		return undefined;
	}
	return (
		(inputTokens * price.inputPerMTokUsd) / 1_000_000 +
		(outputTokens * price.outputPerMTokUsd) / 1_000_000
	);
}
