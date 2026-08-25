/**
 * The strategy seam: what a config does with the calls it is allowed to
 * make, as opposed to which tool it calls (the adapter) or what it feeds it
 * (the prep). A strategy is the fifth axis of `(adapter, model, prompt,
 * prep, strategy)` and is scored exactly like the other four.
 *
 * Three of them, plus the control:
 *
 * - `single` — one call. What every run before this module did, and the
 *   baseline every Δ below is measured against.
 * - `reconcile-repair` — call once, run the receipt's own arithmetic
 *   oracles (`app/lib/reconciliation.ts`), and when one fails hand the
 *   model back its own JSON, the failing check, and the same image, up to
 *   `maxRounds` times.
 * - `self-consistency` — call `k` times and take a per-line majority vote.
 * - `two-model-arbitrate` — call two different configs, and when they
 *   disagree pay for a third call that sees both answers.
 *
 * **A strategy is deliberately not an `ExtractionAdapter`**, for the same
 * reason `routed` is not one: an adapter's contract is one prepared input
 * in, one result out, and every strategy here is a *loop* around that
 * contract. Wiring repair into each adapter would reimplement it five
 * times and make "is the repair the same repair?" unanswerable.
 *
 * Every extra call is recorded on the artifact (`StrategyRecord.calls`),
 * with its own adapter and model, so `score-run.ts` can price a
 * multi-model strategy against each call's own rate instead of billing
 * three calls at the first model's price. Δ cost is a measurement here,
 * not an estimate.
 */

import type { AdapterResult, AdapterUsage } from "../adapters/types";

export const STRATEGY_NAMES = [
	"single",
	"reconcile-repair",
	"self-consistency",
	"two-model-arbitrate",
] as const;
export type StrategyName = (typeof STRATEGY_NAMES)[number];

/** The plan's `k <= 2`: one base call plus at most two repair rounds. */
export const MAX_REPAIR_ROUNDS = 2;
export const DEFAULT_REPAIR_ROUNDS = 2;
export const DEFAULT_VOTE_K = 3;

export type SecondConfig = { adapter: string; model: string };

export type StrategySpec =
	| { name: "single" }
	| { name: "reconcile-repair"; maxRounds: number }
	| { name: "self-consistency"; k: number }
	| { name: "two-model-arbitrate"; second: SecondConfig };

/**
 * What each call in a strategy was *for*. Kept as a closed set because the
 * report counts by role — "how many repair rounds did this run actually
 * pay for" is the question that decides whether a strategy is worth its
 * money.
 */
export type StrategyCallRole =
	| "base"
	| "repair"
	| "vote"
	| "second"
	| "arbiter";

export type StrategyCall = {
	role: StrategyCallRole;
	adapter: string;
	model: string;
	/** Did this call produce a schema-valid receipt? A hard failure still costs money. */
	ok: boolean;
	usage?: AdapterUsage;
};

/**
 * Everything a strategy did to one receipt, stamped on that receipt's
 * artifact. Structural only — counts, roles, verdicts — and never a field
 * value or a line name: artifacts stay out of git, but these records are
 * summarized into a committed report, and the anonymization contract
 * (`score/report.ts`) is easiest to keep when the data flowing toward it
 * never held receipt text in the first place.
 */
export type StrategyRecord = {
	name: StrategyName;
	calls: StrategyCall[];
	/** True when the strategy paid for anything beyond its base call(s) on this receipt. */
	fired: boolean;
	/** True when that extra work actually changed the answer that got scored. */
	changed: boolean;
	/** One structural sentence about this receipt, for the run summary. */
	note: string;
	/** `reconcile-repair`: oracle failures before the first repair and after the last accepted one. */
	reconcileFailures?: { before: number; after: number };
	/** `self-consistency`: how many candidates could vote, and how unanimous they were. */
	votes?: { candidates: number; lines: number; unanimousLines: number };
	/** `two-model-arbitrate`: how many lines the two configs disagreed on. */
	disagreements?: number;
};

export type StrategyOutcome =
	| { status: "extracted"; result: AdapterResult; record: StrategyRecord }
	| { status: "skipped"; reason: string; record?: StrategyRecord };

export function formatStrategy(spec: StrategySpec): string {
	switch (spec.name) {
		case "single":
			return "single";
		case "reconcile-repair":
			return `reconcile-repair(maxRounds=${spec.maxRounds})`;
		case "self-consistency":
			return `self-consistency(k=${spec.k})`;
		case "two-model-arbitrate":
			return `two-model-arbitrate(second=${spec.second.adapter}:${spec.second.model})`;
	}
}

/** The parameters worth recording in a manifest, flattened for JSON. */
export function strategyParams(
	spec: StrategySpec,
): Record<string, string | number> {
	switch (spec.name) {
		case "single":
			return {};
		case "reconcile-repair":
			return { maxRounds: spec.maxRounds };
		case "self-consistency":
			return { k: spec.k };
		case "two-model-arbitrate":
			return { second: `${spec.second.adapter}:${spec.second.model}` };
	}
}

/** The strategy id that goes into a run id and a config id — no parentheses, no spaces. */
export function strategySlug(spec: StrategySpec): string {
	switch (spec.name) {
		case "single":
			return "single";
		case "reconcile-repair":
			return `repair-k${spec.maxRounds}`;
		case "self-consistency":
			return `vote-k${spec.k}`;
		case "two-model-arbitrate":
			return "arbitrate";
	}
}
