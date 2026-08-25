/**
 * `self-consistency`: call the same config `k` times and keep the answer a
 * majority of the calls agree on, line by line (`vote.ts`).
 *
 * **`temperature: 0` was expected to leave this strategy nothing to do, and
 * it does not.** The bench pins the temperature wherever the provider allows
 * it (`adapters/openai-client.ts`), so k identical requests were expected to
 * return k identical answers. Measured on the dev split: three
 * `gpt-4o-2024-11-20` calls seconds apart returned three distinct answers on
 * 10 of 12 receipts, and 18% of kept lines were unanimous field for field.
 * The vote therefore has real disagreement to resolve — and the unanimity
 * count on every record is what keeps that claim checkable per run rather
 * than inherited from this comment.
 *
 * Hard failures do not vote. If some calls hard-fail the vote runs over the
 * survivors and the record says how many there were — a k=3 run where two
 * calls failed is a single call at triple the price, and the report should
 * be able to say so.
 */

import type { AdapterResult } from "../adapters/types";
import { callRecord, combineResults } from "./combine";
import type { StrategyContext } from "./context";
import type { StrategyCall, StrategyOutcome } from "./types";
import { type VoteCandidate, voteReceipt } from "./vote";

export async function runSelfConsistency(
	ctx: StrategyContext,
	spec: { k: number },
): Promise<StrategyOutcome> {
	const results: AdapterResult[] = [];
	const calls: StrategyCall[] = [];

	for (let i = 0; i < spec.k; i += 1) {
		const attempt = await ctx.attempt(ctx.primary, ctx.baseConfig);
		if (attempt.status === "skipped") {
			// Every call has the same adapter and the same prepared input, so a
			// skip on the first is a skip on all of them.
			if (results.length === 0) return attempt;
			break;
		}
		results.push(attempt.result);
		calls.push(
			callRecord(
				i === 0 ? "base" : "vote",
				ctx.primary.id,
				ctx.baseConfig.model,
				attempt.result,
			),
		);
	}

	const candidates: VoteCandidate[] = results
		.map((result, candidate) => ({ candidate, receipt: result.receipt }))
		.filter((entry): entry is VoteCandidate => entry.receipt !== null);

	const first = results[0];
	const vote = voteReceipt(candidates, ctx.primary.discountConvention);

	// Nothing to keep from the vote — every call hard-failed, or the majority
	// kept no line at all. The first call's own result (failure and all) is
	// what gets scored, so this looks like the single call it effectively was.
	if (vote.receipt === null) {
		return {
			status: "extracted",
			result: combineResults(first, results),
			record: {
				name: "self-consistency",
				calls,
				fired: results.length > 1,
				changed: false,
				note: `${candidates.length}/${results.length} call(s) returned a receipt; ${vote.reason ?? "no majority receipt"} — the first call's result was kept`,
				votes: {
					candidates: candidates.length,
					lines: vote.lines,
					unanimousLines: vote.unanimousLines,
				},
			},
		};
	}

	const changed =
		first.receipt === null ||
		JSON.stringify(vote.receipt) !== JSON.stringify(first.receipt);

	// `failure` is cleared deliberately: when the first call hard-failed but
	// the others voted a receipt through, the run did produce an answer, and
	// carrying the first call's failure forward would score it as a hard
	// failure that the strategy actually recovered from.
	const voted: AdapterResult = {
		...first,
		receipt: vote.receipt,
		failure: undefined,
	};
	return {
		status: "extracted",
		result: combineResults(voted, results),
		record: {
			name: "self-consistency",
			calls,
			fired: results.length > 1,
			changed,
			note: `${candidates.length}/${results.length} call(s) voted; ${vote.unanimousLines}/${vote.lines} kept line(s) unanimous; the vote ${changed ? "changed" : "matched"} the first call's answer`,
			votes: {
				candidates: candidates.length,
				lines: vote.lines,
				unanimousLines: vote.unanimousLines,
			},
		},
	};
}
