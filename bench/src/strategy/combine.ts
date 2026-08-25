/**
 * Folds the several `AdapterResult`s a strategy paid for into the single
 * result the rest of the pipeline scores, prices and stores.
 *
 * The chosen receipt is whichever one the strategy decided on; the *cost* is
 * every call it made, summed (`usage.ts`) — including the calls whose answers
 * were thrown away. A repair round that was rejected still billed, and a
 * strategy that hid its rejected rounds from the cost column would look
 * better than it is.
 *
 * `raw` stays the single raw response when only one call happened, so a
 * strategy that did not fire on a receipt leaves an artifact shaped exactly
 * like an ordinary single-call one, and becomes the array of every raw
 * response as soon as it did — same convention as `merge-tiles.ts`.
 */

import type { AdapterResult } from "../adapters/types";
import { sumUsage } from "../usage";
import type { StrategyCall, StrategyCallRole } from "./types";

export function combineResults(
	chosen: AdapterResult,
	all: readonly AdapterResult[],
): AdapterResult {
	if (all.length === 0) {
		throw new Error("combineResults: a strategy must make at least one call");
	}
	return {
		raw: all.length === 1 ? all[0].raw : all.map((result) => result.raw),
		receipt: chosen.receipt,
		failure: chosen.failure,
		usage: sumUsage(all.map((result) => result.usage)),
		latencyMs: all.reduce((sum, result) => sum + result.latencyMs, 0),
	};
}

/** One row of the per-receipt cost trail: what the call was for, who was billed, and whether it worked. */
export function callRecord(
	role: StrategyCallRole,
	adapter: string,
	model: string,
	result: AdapterResult,
): StrategyCall {
	return {
		role,
		adapter,
		model,
		ok: result.receipt !== null,
		usage: result.usage,
	};
}
