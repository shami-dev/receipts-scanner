/**
 * Resolves a `StrategySpec` into something runnable, and drives it over a
 * split — the strategy axis's counterpart to `routed-run.ts`.
 *
 * Two jobs, kept apart on purpose:
 *
 * - `resolveStrategy` runs **once per run**, before the first paid call. It
 *   loads the template, refuses a strategy the adapter cannot support, and
 *   names every extra config the strategy can reach so `cli/run.ts` can
 *   preflight its API keys and version pinning the same way a routed run
 *   preflights the routing table's targets.
 * - `runOneWithStrategy` runs **per receipt**, and does nothing but bind an
 *   `attempt` to that receipt and hand it to the strategy.
 *
 * The prepared input is not passed around: every attempt goes back through
 * `runOneReceipt`, so a repair round gets the same prep, the same tiling and
 * the same `accepts()` gate the base call did, and every step of prep is
 * content-addressed cached (`cache.ts`) so re-preparing between rounds costs
 * nothing.
 */

import type { ExtractionAdapter, RunConfig } from "../adapters/types";
import { hashPrompt } from "../manifest";
import type { PrepName } from "../prep";
import {
	type ReceiptSource,
	type RunArtifact,
	type RunnerDeps,
	runOneReceipt,
} from "../runner";
import type { Attempt, StrategyContext } from "./context";
import {
	ARBITRATE_PROMPT_FILE,
	loadStrategyTemplate,
	REPAIR_PROMPT_FILE,
} from "./prompts";
import { runReconcileRepair } from "./reconcile-repair";
import { runSelfConsistency } from "./self-consistency";
import { runTwoModelArbitrate } from "./two-model-arbitrate";
import {
	formatStrategy,
	MAX_REPAIR_ROUNDS,
	type StrategyOutcome,
	type StrategySpec,
} from "./types";

export type ExtraTarget = { adapter: ExtractionAdapter; model: string };

export type ResolvedStrategy = {
	spec: StrategySpec;
	/** Bench-relative path of the template the extra calls use, or `null` when the strategy adds no instructions. */
	promptFile: string | null;
	promptHash: string | null;
	/** Configs this strategy can call besides the primary — preflighted for env and pinning by the caller. */
	extraTargets: ExtraTarget[];
	run: (ctx: StrategyContext) => Promise<StrategyOutcome>;
};

export type ResolveDeps = {
	getAdapter: (id: string) => ExtractionAdapter | undefined;
	/** Injected in tests so no strategy test reads `prompts/` off disk. */
	loadTemplate?: (file: string) => string;
};

/**
 * A fixed-schema doc parser takes no instructions at all, so there is no way
 * to hand it back its own answer — and running it k times returns the same
 * answer k times at k times the price. Refusing here is what stops a
 * meaningless run from being started and then explained away in the report.
 */
function assertTakesInstructions(
	adapter: ExtractionAdapter,
	spec: StrategySpec,
	role: string,
): void {
	if (adapter.usesPrompt === false) {
		throw new Error(
			`adapter "${adapter.id}" takes no prompt, so it cannot run the "${spec.name}" strategy as the ${role}: a strategy either hands the tool back its own answer or asks it again, and a fixed-schema doc parser can do neither`,
		);
	}
}

/**
 * Scoring reads the discount convention, the date granularity and the
 * not-attempted set off *one* adapter for the whole run (`score-run.ts`), and
 * an arbitrated receipt is one receipt however many configs contributed to
 * it. Two configs that disagree on those conventions would therefore be
 * scored under whichever one happened to be primary, silently.
 */
function assertSameConventions(
	primary: ExtractionAdapter,
	second: ExtractionAdapter,
): void {
	const differences: string[] = [];
	if (primary.discountConvention !== second.discountConvention) {
		differences.push(
			`discount convention (${primary.discountConvention} vs ${second.discountConvention})`,
		);
	}
	if (
		(primary.dateGranularity ?? "second") !==
		(second.dateGranularity ?? "second")
	) {
		differences.push(
			`date granularity (${primary.dateGranularity ?? "second"} vs ${second.dateGranularity ?? "second"})`,
		);
	}
	const primaryNotAttempted = [...(primary.notAttemptedFields ?? [])].sort();
	const secondNotAttempted = [...(second.notAttemptedFields ?? [])].sort();
	if (primaryNotAttempted.join(",") !== secondNotAttempted.join(",")) {
		differences.push("the set of fields the schema cannot express");
	}
	if (differences.length > 0) {
		throw new Error(
			`"${primary.id}" and "${second.id}" disagree on ${differences.join(", ")} — arbitrating between them would produce one receipt that scoring can only interpret under one of the two conventions`,
		);
	}
}

export function resolveStrategy(
	primary: ExtractionAdapter,
	primaryModel: string,
	spec: StrategySpec,
	deps: ResolveDeps,
): ResolvedStrategy {
	const loadTemplate = deps.loadTemplate ?? loadStrategyTemplate;

	// The control is not a strategy with an empty loop: `runner.ts` runs it
	// directly, and routing it through here would stamp a strategy record on
	// every ordinary run's artifacts and quietly change what a `single` run
	// looks like on disk.
	if (spec.name === "single") {
		throw new Error(
			'a "single" run does not go through the strategy layer — call runAll() directly',
		);
	}

	assertTakesInstructions(primary, spec, "primary config");

	if (spec.name === "reconcile-repair") {
		if (spec.maxRounds < 1 || spec.maxRounds > MAX_REPAIR_ROUNDS) {
			throw new Error(
				`${formatStrategy(spec)}: maxRounds must be between 1 and ${MAX_REPAIR_ROUNDS}`,
			);
		}
		const template = loadTemplate(REPAIR_PROMPT_FILE);
		return {
			spec,
			promptFile: REPAIR_PROMPT_FILE,
			promptHash: hashPrompt(template),
			extraTargets: [],
			run: (ctx) => runReconcileRepair(ctx, spec, template),
		};
	}

	if (spec.name === "self-consistency") {
		if (spec.k < 3 || spec.k % 2 === 0) {
			throw new Error(
				`${formatStrategy(spec)}: k must be an odd number of at least 3 — an even vote has no majority, and k=1 is just a single run`,
			);
		}
		return {
			spec,
			promptFile: null,
			promptHash: null,
			extraTargets: [],
			run: (ctx) => runSelfConsistency(ctx, spec),
		};
	}

	const second = deps.getAdapter(spec.second.adapter);
	if (!second) {
		throw new Error(
			`unknown adapter "${spec.second.adapter}" for the second config`,
		);
	}
	assertTakesInstructions(second, spec, "second config");
	assertSameConventions(primary, second);
	if (second.id === primary.id && spec.second.model === primaryModel) {
		throw new Error(
			`the second config is the primary config (${primaryModel} on "${primary.id}") — asking one config to arbitrate against itself is self-consistency with k=2, and an even vote has no majority`,
		);
	}
	const template = loadTemplate(ARBITRATE_PROMPT_FILE);
	return {
		spec,
		promptFile: ARBITRATE_PROMPT_FILE,
		promptHash: hashPrompt(template),
		extraTargets: [{ adapter: second, model: spec.second.model }],
		run: (ctx) =>
			runTwoModelArbitrate(ctx, {
				second,
				secondModel: spec.second.model,
				template,
			}),
	};
}

/**
 * The strategy layer adds nothing to what the runner already needs: the
 * second config in an arbitrated run is a different model reading the same
 * shared prompt, which is `baseConfig` with its model swapped.
 */
export type StrategyRunDeps = RunnerDeps;

export async function runOneWithStrategy(
	primary: ExtractionAdapter,
	source: ReceiptSource,
	prep: PrepName,
	baseConfig: RunConfig,
	strategy: ResolvedStrategy,
	repeat: number,
	deps: StrategyRunDeps,
): Promise<RunArtifact> {
	const attempt: Attempt = async (adapter, config) => {
		const artifact = await runOneReceipt(
			adapter,
			source,
			prep,
			config,
			repeat,
			deps,
		);
		return artifact.status === "extracted"
			? { status: "extracted", result: artifact.result }
			: { status: "skipped", reason: artifact.reason };
	};

	const outcome = await strategy.run({
		primary,
		baseConfig,
		attempt,
	});

	if (outcome.status === "skipped") {
		return {
			receiptId: source.id,
			repeat,
			status: "skipped",
			reason: outcome.reason,
			...(outcome.record ? { strategy: outcome.record } : {}),
		};
	}
	return {
		receiptId: source.id,
		repeat,
		status: "extracted",
		result: outcome.result,
		strategy: outcome.record,
	};
}

export async function runAllWithStrategy(
	primary: ExtractionAdapter,
	sources: readonly ReceiptSource[],
	prep: PrepName,
	baseConfig: RunConfig,
	strategy: ResolvedStrategy,
	repeats: number,
	deps: StrategyRunDeps,
): Promise<RunArtifact[]> {
	const artifacts: RunArtifact[] = [];
	for (const source of sources) {
		for (let repeat = 0; repeat < repeats; repeat += 1) {
			artifacts.push(
				await runOneWithStrategy(
					primary,
					source,
					prep,
					baseConfig,
					strategy,
					repeat,
					deps,
				),
			);
		}
	}
	return artifacts;
}
