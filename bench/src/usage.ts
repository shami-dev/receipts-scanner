/**
 * Summing `AdapterUsage` across the several provider calls that can stand
 * behind one scored receipt.
 *
 * Two things in the bench produce more than one call per receipt: the
 * `tiled` prep (one call per vertical strip, `merge-tiles.ts`) and the
 * repair strategies (`strategy/`, one call per round or vote). Both need
 * the same arithmetic and both need it to be *summed* rather than averaged:
 * every call was separately billed and separately waited for, and the whole
 * point of measuring a strategy is comparing its real cost against the
 * single call it replaces.
 *
 * `undefined` in, `undefined` out — a provider that reported no usage is
 * not a provider that used nothing, and `pricing.ts` already refuses to
 * turn a missing count into a free call.
 */

import type { AdapterUsage } from "./adapters/types";

function sumDefined(
	values: readonly (number | undefined)[],
): number | undefined {
	const defined = values.filter((v): v is number => v !== undefined);
	if (defined.length === 0) return undefined;
	return defined.reduce((a, b) => a + b, 0);
}

/** `undefined` only when every call reported no usage at all. */
export function sumUsage(
	usages: readonly (AdapterUsage | undefined)[],
): AdapterUsage | undefined {
	const defined = usages.filter((u): u is AdapterUsage => u !== undefined);
	if (defined.length === 0) return undefined;
	return {
		inputTokens: sumDefined(defined.map((u) => u.inputTokens)),
		outputTokens: sumDefined(defined.map((u) => u.outputTokens)),
		pages: sumDefined(defined.map((u) => u.pages)),
		costUsd: sumDefined(defined.map((u) => u.costUsd)),
	};
}
