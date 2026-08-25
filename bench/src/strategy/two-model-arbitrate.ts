/**
 * `two-model-arbitrate`: read the receipt with two different configs, and
 * pay for a third call only where they disagree.
 *
 * The premise is that two models' mistakes are less correlated than one
 * model's are with itself — which is precisely what `self-consistency`
 * cannot assume at temperature 0. Disagreement is therefore a per-receipt
 * signal that something on the page is hard to read, available without a
 * gold file, and the arbiter is spent only on the receipts that produce it.
 *
 * Design decisions worth stating, because each one could have gone the other
 * way and would change what the number means:
 *
 * - **The arbiter is the primary config**, re-called with both candidates in
 *   front of it. A third model would be a third variable, and the plan's rule
 *   is one axis at a time; this keeps the comparison "primary alone" vs
 *   "primary with a second opinion".
 * - **The arbiter sees the image again**, not just the two JSONs. An arbiter
 *   choosing between two texts is a vote with extra steps; the point is to
 *   re-read the disputed part of the receipt.
 * - **Agreement short-circuits.** Two identical answers cost two calls and
 *   return the primary's, so the strategy's cost scales with how often the
 *   configs actually differ — which the record counts per receipt.
 * - **The arbiter's answer is taken as final when it parses**, with no
 *   "accept only if better" filter. There is no oracle here that says which
 *   of three answers is closest to the paper, and inventing one out of
 *   reconciliation would silently turn this into a second repair strategy.
 *   If arbitration makes things worse, the gold-scored delta is supposed to
 *   show that.
 */

import type { AdapterResult, ExtractionAdapter } from "../adapters/types";
import { callRecord, combineResults } from "./combine";
import { type StrategyContext, withPrompt } from "./context";
import { composeArbitrationPrompt } from "./prompts";
import type { StrategyCall, StrategyOutcome, StrategyRecord } from "./types";
import { countDisagreements } from "./vote";

export type ArbitrateDeps = {
	second: ExtractionAdapter;
	secondModel: string;
	template: string;
};

function record(
	fields: Omit<StrategyRecord, "name" | "calls"> & { calls: StrategyCall[] },
): StrategyRecord {
	return { name: "two-model-arbitrate", ...fields };
}

export async function runTwoModelArbitrate(
	ctx: StrategyContext,
	deps: ArbitrateDeps,
): Promise<StrategyOutcome> {
	const primaryAttempt = await ctx.attempt(ctx.primary, ctx.baseConfig);
	if (primaryAttempt.status === "skipped") return primaryAttempt;

	const results: AdapterResult[] = [primaryAttempt.result];
	const calls: StrategyCall[] = [
		callRecord(
			"base",
			ctx.primary.id,
			ctx.baseConfig.model,
			primaryAttempt.result,
		),
	];

	const extracted = (
		chosen: AdapterResult,
		fields: Omit<StrategyRecord, "name" | "calls">,
	): StrategyOutcome => ({
		status: "extracted",
		result: combineResults(chosen, results),
		record: record({ ...fields, calls }),
	});

	const secondAttempt = await ctx.attempt(deps.second, {
		...ctx.baseConfig,
		model: deps.secondModel,
	});

	// The second config declining this input is a real outcome, not an error:
	// `anthropic-vision` refuses an image over 8000px, `pdf-text` refuses
	// anything without a text layer. The primary's answer stands alone, at one
	// call's cost, and the record says why there was nothing to arbitrate.
	if (secondAttempt.status === "skipped") {
		return extracted(primaryAttempt.result, {
			fired: false,
			changed: false,
			note: `second config skipped this input (${secondAttempt.reason}) — the primary's answer was kept`,
		});
	}

	results.push(secondAttempt.result);
	calls.push(
		callRecord(
			"second",
			deps.second.id,
			deps.secondModel,
			secondAttempt.result,
		),
	);

	const primaryReceipt = primaryAttempt.result.receipt;
	const secondReceipt = secondAttempt.result.receipt;

	if (primaryReceipt === null || secondReceipt === null) {
		// One side has nothing to compare. If it is the primary that failed and
		// the second succeeded, the second's answer is strictly better than a
		// recorded hard failure, and taking it is the whole point of having
		// asked twice.
		const chosen =
			primaryReceipt === null && secondReceipt !== null
				? secondAttempt.result
				: primaryAttempt.result;
		return extracted(chosen, {
			fired: false,
			changed: chosen !== primaryAttempt.result,
			note:
				primaryReceipt === null && secondReceipt !== null
					? "primary hard-failed and the second config did not — the second's answer was kept, with no arbitration call"
					: "one config hard-failed, leaving nothing to arbitrate against",
		});
	}

	const disagreements = countDisagreements(
		primaryReceipt,
		secondReceipt,
		ctx.primary.discountConvention,
	);

	if (disagreements === 0) {
		return extracted(primaryAttempt.result, {
			fired: false,
			changed: false,
			note: "the two configs agreed field for field — no arbitration call was made",
			disagreements: 0,
		});
	}

	const arbitration = await ctx.attempt(
		ctx.primary,
		withPrompt(
			ctx.baseConfig,
			composeArbitrationPrompt(
				ctx.baseConfig.prompt ?? "",
				deps.template,
				primaryReceipt,
				secondReceipt,
			),
		),
	);
	if (arbitration.status === "skipped") {
		return extracted(primaryAttempt.result, {
			fired: false,
			changed: false,
			note: `${disagreements} disagreement(s), but the arbitration call was skipped (${arbitration.reason})`,
			disagreements,
		});
	}

	results.push(arbitration.result);
	calls.push(
		callRecord(
			"arbiter",
			ctx.primary.id,
			ctx.baseConfig.model,
			arbitration.result,
		),
	);

	if (arbitration.result.receipt === null) {
		return extracted(primaryAttempt.result, {
			fired: true,
			changed: false,
			note: `${disagreements} disagreement(s); the arbitration call hard-failed and the primary's answer was kept`,
			disagreements,
		});
	}

	const changed =
		JSON.stringify(arbitration.result.receipt) !==
		JSON.stringify(primaryReceipt);
	return extracted(arbitration.result, {
		fired: true,
		changed,
		note: `${disagreements} disagreement(s) sent to arbitration; the arbiter's answer was kept and ${changed ? "differs from" : "matches"} the primary's`,
		disagreements,
	});
}
