/**
 * `reconcile-repair`: extract once, run the receipt's own arithmetic oracles
 * over the answer, and when one fails hand the model back its own JSON, the
 * failing check and the same image — up to `maxRounds` times.
 *
 * This is the one strategy the corpus argues for directly. The oracles
 * (`app/lib/reconciliation.ts`) fire on 60% of dev-split receipts for the
 * baseline config, and a failing total is usually a *dropped line* — the
 * exact defect the bench set out to measure. So the repair signal is free,
 * per-receipt, and points at the known failure mode instead of at a generic
 * "try again".
 *
 * Three rules keep it from being a way to launder a worse answer:
 *
 * 1. **A repair is only accepted if it fails strictly fewer oracles.** A
 *    round that fixes the total by breaking the savings check is rejected and
 *    the earlier answer is kept — but it is still billed and still recorded.
 * 2. **A rejected round ends the loop.** At temperature 0 the next round
 *    would be handed the same evidence and return much the same answer; a
 *    second round after a rejection is more likely to buy noise than a fix.
 * 3. **Passing the oracles is not the same as being right, and the report
 *    says so.** The oracles are arithmetic self-consistency, not truth: a
 *    model can satisfy the total check by inventing a line as easily as by
 *    finding the one it missed. `reconcilePassRate` therefore cannot be this
 *    strategy's success metric — the gold-scored metrics are, and if
 *    `reconcilePassRate` rises while `lineF1` falls, the repair is
 *    fabricating and that is the finding.
 */

import type { ReconciliationFailure } from "../../../app/lib/reconciliation";
import type { AdapterResult } from "../adapters/types";
import { reconcileCanonicalReceipt } from "../reconcile";
import type { CanonicalReceipt } from "../schema";
import { callRecord, combineResults } from "./combine";
import { type StrategyContext, withPrompt } from "./context";
import { composeRepairPrompt } from "./prompts";
import type { StrategyCall, StrategyOutcome, StrategyRecord } from "./types";

function failuresOf(receipt: CanonicalReceipt): ReconciliationFailure[] {
	return reconcileCanonicalReceipt(receipt).failures;
}

function record(
	fields: Omit<StrategyRecord, "name" | "calls"> & { calls: StrategyCall[] },
): StrategyRecord {
	return { name: "reconcile-repair", ...fields };
}

export async function runReconcileRepair(
	ctx: StrategyContext,
	spec: { maxRounds: number },
	template: string,
): Promise<StrategyOutcome> {
	const base = await ctx.attempt(ctx.primary, ctx.baseConfig);
	if (base.status === "skipped") return base;

	const results: AdapterResult[] = [base.result];
	const calls: StrategyCall[] = [
		callRecord("base", ctx.primary.id, ctx.baseConfig.model, base.result),
	];

	const extracted = (
		chosen: AdapterResult,
		fields: Omit<StrategyRecord, "name" | "calls">,
	): StrategyOutcome => ({
		status: "extracted",
		result: combineResults(chosen, results),
		record: record({ ...fields, calls }),
	});

	if (base.result.receipt === null) {
		return extracted(base.result, {
			fired: false,
			changed: false,
			note: "base call hard-failed — there is no JSON to hand back, so no repair was attempted",
		});
	}

	// Two bindings rather than one narrowed result: `receipt` is non-null from
	// the check above, and TypeScript loses that the moment the next `await`
	// runs, so the receipt is carried separately instead of re-asserted.
	let bestResult: AdapterResult = base.result;
	let bestReceipt: CanonicalReceipt = base.result.receipt;
	let failures = failuresOf(bestReceipt);
	const before = failures.length;

	if (before === 0) {
		return extracted(bestResult, {
			fired: false,
			changed: false,
			note: "reconciled on the first call — no repair needed",
			reconcileFailures: { before: 0, after: 0 },
		});
	}

	let rounds = 0;
	let rejected = false;
	let hardFailed = false;

	while (failures.length > 0 && rounds < spec.maxRounds) {
		rounds += 1;
		const prompt = composeRepairPrompt(
			ctx.baseConfig.prompt ?? "",
			template,
			bestReceipt,
			failures,
		);
		const round = await ctx.attempt(
			ctx.primary,
			withPrompt(ctx.baseConfig, prompt),
		);
		// Unreachable through `run.ts` — the repair round is the same adapter
		// on the same prepared input the base call already accepted — but a
		// skipped round is not a reason to lose the answer we already have.
		if (round.status === "skipped") break;

		results.push(round.result);
		calls.push(
			callRecord("repair", ctx.primary.id, ctx.baseConfig.model, round.result),
		);

		if (round.result.receipt === null) {
			hardFailed = true;
			break;
		}

		const roundFailures = failuresOf(round.result.receipt);
		if (roundFailures.length >= failures.length) {
			rejected = true;
			break;
		}

		bestResult = round.result;
		bestReceipt = round.result.receipt;
		failures = roundFailures;
	}

	const changed = bestResult !== base.result;
	const notes = [
		`${before} oracle failure(s) after the base call, ${rounds} repair round(s) paid for`,
		changed
			? `repair accepted (${before} -> ${failures.length} failure(s))`
			: "repair rejected — the base answer was kept",
	];
	if (rejected) {
		notes.push("a round did not reduce the failure count, so the loop stopped");
	}
	if (hardFailed) notes.push("a repair round hard-failed");

	return extracted(bestResult, {
		fired: rounds > 0,
		changed,
		note: notes.join("; "),
		reconcileFailures: { before, after: failures.length },
	});
}
