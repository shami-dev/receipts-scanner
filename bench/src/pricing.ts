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

export type TokenPrice = { inputPerMTokUsd: number; outputPerMTokUsd: number };

/**
 * A doc parser bills per page, not per token — there is no prompt and no
 * completion to count. Keeping the two shapes as separate variants rather
 * than faking a token rate is what stops `costUsdFor` from quietly returning
 * a number for a model it cannot price that way.
 */
export type PagePrice = { perPageUsd: number };

export type ModelPrice = TokenPrice | PagePrice;

export function isPagePrice(price: ModelPrice): price is PagePrice {
	return "perPageUsd" in price;
}

export type PricingTable = {
	retrievedAt: string;
	source: string;
	models: Record<string, ModelPrice>;
};

export const PRICING_PATH = join(import.meta.dirname, "..", "pricing.json");

export function loadPricing(path: string = PRICING_PATH): PricingTable {
	return JSON.parse(readFileSync(path, "utf-8"));
}

/** `undefined` when the model has no pinned entry, or is priced per page — never a fabricated cost. */
export function costUsdFor(
	pricing: PricingTable,
	model: string,
	inputTokens: number | undefined,
	outputTokens: number | undefined,
): number | undefined {
	const price = pricing.models[model];
	if (
		!price ||
		isPagePrice(price) ||
		inputTokens === undefined ||
		outputTokens === undefined
	) {
		return undefined;
	}
	return (
		(inputTokens * price.inputPerMTokUsd) / 1_000_000 +
		(outputTokens * price.outputPerMTokUsd) / 1_000_000
	);
}

/** The per-page counterpart, for adapters that report `usage.pages` instead of tokens. */
export function costUsdForPages(
	pricing: PricingTable,
	model: string,
	pages: number | undefined,
): number | undefined {
	const price = pricing.models[model];
	if (!price || !isPagePrice(price) || pages === undefined) return undefined;
	return pages * price.perPageUsd;
}

export type Spend = {
	/** Summed cost of the responses that had a pinned price. */
	knownUsd: number;
	pricedCount: number;
	/** Responses whose model has no entry in `pricing.json` — their real cost is not zero, it is unknown. */
	unpricedCount: number;
};

export function summarizeSpend(costs: readonly (number | undefined)[]): Spend {
	let knownUsd = 0;
	let pricedCount = 0;
	let unpricedCount = 0;
	for (const cost of costs) {
		if (cost === undefined) unpricedCount += 1;
		else {
			knownUsd += cost;
			pricedCount += 1;
		}
	}
	return { knownUsd, pricedCount, unpricedCount };
}

/**
 * Renders spend so an unpriced model never reads as a free one. Summing
 * `costUsd ?? 0` prints "$0.0000 spent" for a run that actually cost real
 * money on a model nobody has priced yet — observed on a `gpt-5.5` run that
 * billed ~139K input tokens and reported zero. "Unknown" is the honest
 * answer, and it names the fix.
 */
export function formatSpend(spend: Spend, model: string): string {
	if (spend.unpricedCount === 0) return `~$${spend.knownUsd.toFixed(4)} spent`;
	if (spend.pricedCount === 0) {
		return `spend unknown — no pinned price for "${model}" in pricing.json`;
	}
	return `~$${spend.knownUsd.toFixed(4)} spent across ${spend.pricedCount} response(s), plus ${spend.unpricedCount} unpriced (no entry for "${model}" in pricing.json)`;
}
