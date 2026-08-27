/**
 * Loads a run's manifest and artifacts, scores them against the gold corpus,
 * and aggregates. Shared by `cli/report.ts` (scores one run) and
 * `cli/compare.ts` (scores two runs and pairs them) so the scoring path is
 * defined exactly once — a second, slightly-different copy in `compare.ts`
 * is exactly how two reports could quietly disagree about the same run.
 *
 * Network-free: reads only what `bench run` already wrote to disk.
 *
 * The conventions scoring needs — the discount convention, the date
 * granularity, the fields a tool cannot express — are properties of the
 * *adapter*, and a `routed` run uses a different adapter per receipt. So the
 * adapter is resolved per artifact from the route it recorded, falling back
 * to the manifest's single adapter for every ordinary run (and for every run
 * artifact written before routes existed).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAdapter } from "./adapters/registry";
import type { AdapterUsage, ExtractionAdapter } from "./adapters/types";
import { loadCorpus } from "./corpus";
import type { RunManifest } from "./manifest";
import {
	costUsdFor,
	costUsdForPages,
	loadPricing,
	type PricingTable,
} from "./pricing";
import {
	type RouteRecord,
	RUNS_DIR,
	type RunArtifact,
	readArtifacts,
} from "./runner";
import {
	type Aggregate,
	aggregate,
	collectForbiddenStrings,
	type GoldEntry,
	type Prediction,
	type ReceiptScore,
	type RepeatAggregate,
	scoreReceipt,
	summarizeRepeats,
} from "./score";
import type { StrategyRecord } from "./strategy/types";

/**
 * One repeat's worth of scoring — exactly what a standalone single-repeat run
 * produces. `--repeat 3` yields three of these, scored independently.
 */
export type ScoredArtifacts = {
	scores: ReceiptScore[];
	summary: Aggregate;
	forbidden: string[];
	skippedCount: number;
	/** Per-receipt route, for a `routed` run. Empty for an ordinary single-config run. */
	routes: ReadonlyMap<string, RouteRecord>;
	/** Per-receipt strategy record, for a run with a strategy. Empty for a single-call run. */
	strategies: StrategyRecord[];
};

export type RepeatScore = ScoredArtifacts & { repeat: number };

/** What `--intersect` had to drop to make the repeats comparable. `null` when every repeat scored the same receipts. */
export type IntersectInfo = {
	/** Receipt ids not scored in *every* repeat, excluded from all of them. */
	excluded: string[];
	/** Receipts common to every repeat — the set every per-repeat score is now over. */
	commonReceiptCount: number;
};

export type ScoredRun = ScoredArtifacts & {
	manifest: RunManifest;
	/**
	 * One entry per repeat index found on disk, ascending. Exactly one for every
	 * stored run today (`--repeat` defaulted to 1 and was never passed). The
	 * top-level `scores` / `summary` / `routes` / `strategies` mirror `repeats[0]`.
	 */
	repeats: RepeatScore[];
	/** Cross-repeat mean / min / max / spread / n per headline metric. `n === 1`, `spread === 0` for a single-repeat run. */
	repeatSummary: RepeatAggregate;
	intersect: IntersectInfo | null;
};

/**
 * The cost a receipt would bill *today*, not the number the adapter happened
 * to compute when the run originally executed. `AdapterResult.usage.costUsd`
 * is a snapshot against whatever `pricing.json` said at run time and is
 * never touched again — correcting a rate afterward (a placeholder priced
 * for the first time, a mistake fixed) would otherwise leave every existing
 * run's report silently wrong until it is re-run against a live provider,
 * which defeats the entire point of a pinned, correctable price file. Raw
 * token/page counts are what the artifact actually measured and are kept
 * as-is; only the price applied to them is allowed to move.
 */
export function recomputedCostUsd(
	pricing: PricingTable,
	model: string,
	usage: AdapterUsage | undefined,
): number | undefined {
	if (!usage) return undefined;
	return (
		costUsdFor(pricing, model, usage.inputTokens, usage.outputTokens) ??
		costUsdForPages(pricing, model, usage.pages)
	);
}

/**
 * A strategy's cost is the sum of its calls, each priced at *its own* model's
 * rate. Pricing the summed token counts at one model would be wrong the
 * moment a strategy calls two different models, which `two-model-arbitrate`
 * always does — and quietly wrong, since the number would still look
 * plausible. `undefined` when any call that reported usage has no pinned
 * price: a partial sum is not a cost.
 */
export function strategyCostUsd(
	pricing: PricingTable,
	record: StrategyRecord,
): number | undefined {
	let total = 0;
	let pricedCalls = 0;
	for (const call of record.calls) {
		if (!call.usage) continue;
		const cost = recomputedCostUsd(pricing, call.model, call.usage);
		if (cost === undefined) return undefined;
		total += cost;
		pricedCalls += 1;
	}
	return pricedCalls === 0 ? undefined : total;
}

/**
 * The pure half: everything from artifacts-plus-gold to scores, with no
 * filesystem. Split out so the routed path — a different adapter per
 * artifact — is testable in CI, which never has the corpus and so can never
 * run `scoreRun` itself.
 */
export function scoreArtifacts(
	manifest: RunManifest,
	artifacts: readonly RunArtifact[],
	goldById: ReadonlyMap<string, GoldEntry>,
	lookupAdapter: (id: string) => ExtractionAdapter | undefined = getAdapter,
	pricing: PricingTable = loadPricing(),
): ScoredArtifacts {
	const adapterFor = (artifact: { route?: RouteRecord }): ExtractionAdapter => {
		const id = artifact.route?.adapter ?? manifest.adapter;
		const found = lookupAdapter(id);
		if (!found) {
			throw new Error(
				`unknown adapter "${id}" — a routed run's artifacts must each record the adapter that handled them`,
			);
		}
		return found;
	};
	const modelFor = (artifact: { route?: RouteRecord }): string =>
		artifact.route?.model ?? manifest.model;

	const skipped = artifacts.filter((a) => a.status === "skipped");
	const extracted = artifacts.filter((a) => a.status === "extracted");

	const usedGolds: GoldEntry[] = [];
	const scores = extracted.map((artifact) => {
		const gold = goldById.get(artifact.receiptId);
		if (!gold) {
			throw new Error(
				`artifact for "${artifact.receiptId}" has no matching gold file`,
			);
		}
		usedGolds.push(gold);
		const adapter = adapterFor(artifact);
		const prediction: Prediction = {
			receipt: artifact.result.receipt,
			failure: artifact.result.failure,
			costUsd: artifact.strategy
				? strategyCostUsd(pricing, artifact.strategy)
				: recomputedCostUsd(pricing, modelFor(artifact), artifact.result.usage),
			latencyMs: artifact.result.latencyMs,
		};
		return scoreReceipt(gold, prediction, {
			discountConvention: adapter.discountConvention,
			dateGranularity: adapter.dateGranularity,
			notAttempted: adapter.notAttemptedFields,
		});
	});

	if (scores.length === 0) {
		throw new Error(
			`run "${manifest.runId}" produced no extracted receipts to score`,
		);
	}

	const routes = new Map<string, RouteRecord>();
	for (const artifact of artifacts) {
		if (artifact.route) routes.set(artifact.receiptId, artifact.route);
	}

	return {
		scores,
		summary: aggregate(scores),
		forbidden: collectForbiddenStrings(usedGolds),
		skippedCount: skipped.length,
		routes,
		strategies: artifacts
			.map((artifact) => artifact.strategy)
			.filter((record): record is StrategyRecord => record !== undefined),
	};
}

export type ScoreOptions = {
	/**
	 * Score only the receipts common to every repeat when the repeats scored
	 * different sets — otherwise a mismatch throws. Explicit by design: a mean
	 * over an unequal receipt set measures corpus composition, not model noise.
	 */
	intersect?: boolean;
};

/**
 * The pure multi-repeat half: from every artifact on disk (all repeats) to one
 * `ScoredArtifacts` per repeat plus the cross-repeat summary. No filesystem, so
 * CI can test the grouping and the mismatch guard without the corpus.
 *
 * `--repeat 3` triples the API bill; before this function it scored nothing
 * extra (`score-run.ts` filtered to `repeat === 0`), which is why no config was
 * ever repeated. Each repeat is now run through `scoreArtifacts` exactly as a
 * standalone run is — no new scoring logic, no second artifact shape.
 */
export function scoreRepeats(
	manifest: RunManifest,
	artifacts: readonly RunArtifact[],
	goldById: ReadonlyMap<string, GoldEntry>,
	options: ScoreOptions = {},
	lookupAdapter: (id: string) => ExtractionAdapter | undefined = getAdapter,
	pricing: PricingTable = loadPricing(),
): Omit<ScoredRun, "manifest"> {
	const byRepeat = new Map<number, RunArtifact[]>();
	for (const artifact of artifacts) {
		const list = byRepeat.get(artifact.repeat) ?? [];
		list.push(artifact);
		byRepeat.set(artifact.repeat, list);
	}
	if (byRepeat.size === 0) {
		throw new Error(`run "${manifest.runId}" has no artifacts to score`);
	}
	const repeatIndices = [...byRepeat.keys()].sort((x, y) => x - y);

	// Keyed on *extracted* receipts, not artifact presence: a receipt skipped in
	// one repeat and extracted in another must read as a mismatch, because
	// `summarizeRepeats` would otherwise macro-average over an unequal scored set
	// — the exact thing the guard below exists to reject.
	const idsByRepeat = new Map(
		repeatIndices.map((r) => [
			r,
			new Set(
				(byRepeat.get(r) ?? [])
					.filter((a) => a.status === "extracted")
					.map((a) => a.receiptId),
			),
		]),
	);

	let intersect: IntersectInfo | null = null;
	let scoringArtifacts = byRepeat;

	if (repeatIndices.length > 1) {
		const union = new Set<string>();
		for (const ids of idsByRepeat.values()) {
			for (const id of ids) union.add(id);
		}
		const common = [...union]
			.filter((id) => repeatIndices.every((r) => idsByRepeat.get(r)?.has(id)))
			.sort();

		if (common.length !== union.size) {
			if (!options.intersect) {
				const perRepeat = repeatIndices
					.map((r) => {
						const missing = [...union]
							.filter((id) => !idsByRepeat.get(r)?.has(id))
							.sort();
						return `  repeat ${r}: ${idsByRepeat.get(r)?.size ?? 0} receipt(s)${
							missing.length ? `, missing ${missing.join(", ")}` : ""
						}`;
					})
					.join("\n");
				throw new Error(
					`run "${manifest.runId}" scored different receipts in different repeats — a mean across an unequal receipt set measures corpus composition, not run-to-run variance. Re-run the missing repeats, or pass --intersect to score only the ${common.length} receipt(s) common to all ${repeatIndices.length} repeats.\n${perRepeat}`,
				);
			}
			if (common.length === 0) {
				throw new Error(
					`run "${manifest.runId}" has no receipt scored in every one of its ${repeatIndices.length} repeats — --intersect has nothing to score.`,
				);
			}
			const commonSet = new Set(common);
			scoringArtifacts = new Map(
				repeatIndices.map((r) => [
					r,
					(byRepeat.get(r) ?? []).filter((a) => commonSet.has(a.receiptId)),
				]),
			);
			intersect = {
				excluded: [...union].filter((id) => !commonSet.has(id)).sort(),
				commonReceiptCount: common.length,
			};
		}
	}

	const repeats: RepeatScore[] = repeatIndices.map((r) => ({
		repeat: r,
		...scoreArtifacts(
			manifest,
			scoringArtifacts.get(r) ?? [],
			goldById,
			lookupAdapter,
			pricing,
		),
	}));

	const { repeat: _repeat, ...primary } = repeats[0];
	return {
		...primary,
		repeats,
		repeatSummary: summarizeRepeats(repeats.map((x) => x.summary.overall)),
		intersect,
	};
}

export function scoreRun(runId: string, options: ScoreOptions = {}): ScoredRun {
	const manifest: RunManifest = JSON.parse(
		readFileSync(join(RUNS_DIR, runId, "manifest.json"), "utf-8"),
	);

	const { entries, errors } = loadCorpus();
	if (errors.length > 0) {
		throw new Error(`corpus has ${errors.length} validation error(s)`);
	}
	const goldById = new Map<string, GoldEntry>(
		entries.map((e) => [
			e.gold.id,
			{ id: e.gold.id, strata: e.gold.strata, truth: e.gold.truth },
		]),
	);

	const artifacts = readArtifacts(RUNS_DIR, runId);

	return { manifest, ...scoreRepeats(manifest, artifacts, goldById, options) };
}
