import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AdapterUsage, ExtractionAdapter } from "./adapters/types";
import type { RunManifest } from "./manifest";
import type { PricingTable } from "./pricing";
import type { RunArtifact } from "./runner";
import type { CanonicalReceipt } from "./schema";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import { dropLine } from "./score/mutate";
import type { GoldEntry } from "./score/receipt";
import { scoreArtifacts, scoreRepeats } from "./score-run";
import type { StrategyRecord } from "./strategy/types";
import { TEST_TOUCHES_PATH } from "./test-touches";

function adapter(
	id: string,
	overrides: Partial<ExtractionAdapter> = {},
): ExtractionAdapter {
	return {
		id,
		version: "v1",
		pipeline: "a fake adapter, for tests",
		requiredEnv: [],
		discountConvention: "gross-and-discount",
		accepts: () => true,
		extract: async () => ({ raw: {}, receipt: null, latencyMs: 1 }),
		...overrides,
	};
}

const manifest: RunManifest = {
	runId: "a-run",
	adapter: "manifest-adapter",
	adapterVersion: "v1",
	model: "m",
	prep: "raw",
	split: "dev",
	repeat: 1,
	allowFloating: false,
	promptFile: null,
	promptHash: null,
	gitSha: null,
	corpusHash: "abc",
	createdAt: "2026-08-25T00:00:00.000Z",
};

const gold = goldEntry("r1", simpleReceipt());
const goldById = new Map<string, GoldEntry>([["r1", gold]]);

function extracted(
	route?: RunArtifact["route"],
	usage?: AdapterUsage,
): RunArtifact {
	return {
		receiptId: "r1",
		repeat: 0,
		status: "extracted",
		result: { raw: {}, receipt: gold.truth, latencyMs: 5, usage },
		route,
	};
}

const pricing: PricingTable = {
	retrievedAt: "2026-08-25",
	source: "test fixture",
	models: {
		"current-rate": { inputPerMTokUsd: 10, outputPerMTokUsd: 20 },
		"other-rate": { inputPerMTokUsd: 100, outputPerMTokUsd: 200 },
	},
};

function withStrategy(
	strategy: StrategyRecord,
	usage?: AdapterUsage,
): RunArtifact {
	return { ...extracted(undefined, usage), strategy };
}

function strategyCall(model: string, inputTokens: number) {
	return {
		role: "base" as const,
		adapter: "fake",
		model,
		ok: true,
		usage: { inputTokens, outputTokens: 0 },
	};
}

describe("scoreArtifacts", () => {
	it("uses the manifest's adapter when an artifact records no route", () => {
		const seen: string[] = [];
		const scored = scoreArtifacts(
			manifest,
			[extracted()],
			goldById,
			(id) => {
				seen.push(id);
				return adapter(id);
			},
			pricing,
		);

		expect(seen).toEqual(["manifest-adapter"]);
		expect(scored.scores).toHaveLength(1);
		expect(scored.routes.size).toBe(0);
	});

	it("recomputes cost from stored usage against the pricing table passed in, not a frozen number", () => {
		// Priced as if it billed at half of `current-rate` when it ran — a
		// stand-in for a rate that was wrong, or simply absent, at run time.
		const stale = extracted(undefined, {
			inputTokens: 1000,
			outputTokens: 1000,
			costUsd: 0.001,
		});

		const scored = scoreArtifacts(
			{ ...manifest, model: "current-rate" },
			[stale],
			goldById,
			(id) => adapter(id),
			pricing,
		);

		// (1000 * 10 + 1000 * 20) / 1e6 = 0.03, not the artifact's stale 0.001.
		expect(scored.scores[0]?.costUsd).toBeCloseTo(0.03);
	});

	it("prices a routed artifact against the route's own model, not the manifest's", () => {
		const routed = extracted(
			{
				inputClass: "large-photo",
				decision: "measured",
				adapter: "some-adapter",
				adapterVersion: "v1",
				model: "current-rate",
				prep: "raw",
			},
			{ inputTokens: 1000, outputTokens: 0 },
		);

		const scored = scoreArtifacts(
			{ ...manifest, adapter: "routed", model: "unpriced-objective-name" },
			[routed],
			goldById,
			(id) => adapter(id),
			pricing,
		);

		expect(scored.scores[0]?.costUsd).toBeCloseTo(0.01);
	});

	it("prices a doc parser from its page count, not its (absent) tokens", () => {
		const paged = extracted(undefined, { pages: 2 });
		const pagePricing: PricingTable = {
			...pricing,
			models: { ...pricing.models, "per-page": { perPageUsd: 0.01 } },
		};

		const scored = scoreArtifacts(
			{ ...manifest, model: "per-page" },
			[paged],
			goldById,
			(id) => adapter(id),
			pagePricing,
		);

		expect(scored.scores[0]?.costUsd).toBeCloseTo(0.02);
	});

	it("leaves cost unknown, not zero, for a model with no pricing entry", () => {
		const unpriced = extracted(undefined, {
			inputTokens: 1000,
			outputTokens: 1000,
		});

		const scored = scoreArtifacts(
			{ ...manifest, model: "no-such-model" },
			[unpriced],
			goldById,
			(id) => adapter(id),
			pricing,
		);

		expect(scored.scores[0]?.costUsd).toBeUndefined();
	});

	it("prices a strategy call by call, at each call's own model rate", () => {
		const record: StrategyRecord = {
			name: "two-model-arbitrate",
			calls: [
				strategyCall("current-rate", 1000),
				strategyCall("other-rate", 1000),
				strategyCall("current-rate", 1000),
			],
			fired: true,
			changed: true,
			note: "",
		};

		const scored = scoreArtifacts(
			{ ...manifest, model: "current-rate" },
			// The summed usage on the result would price to 0.03 at the manifest
			// model — the per-call sum is 0.01 + 0.10 + 0.01.
			[withStrategy(record, { inputTokens: 3000, outputTokens: 0 })],
			goldById,
			(id) => adapter(id),
			pricing,
		);

		expect(scored.scores[0]?.costUsd).toBeCloseTo(0.12);
		expect(scored.strategies).toHaveLength(1);
	});

	it("leaves a strategy's cost unknown when one of its calls has no pinned price", () => {
		const record: StrategyRecord = {
			name: "self-consistency",
			calls: [
				strategyCall("current-rate", 1000),
				strategyCall("no-such-model", 1000),
			],
			fired: true,
			changed: false,
			note: "",
		};

		const scored = scoreArtifacts(
			{ ...manifest, model: "current-rate" },
			[withStrategy(record, { inputTokens: 2000, outputTokens: 0 })],
			goldById,
			(id) => adapter(id),
			pricing,
		);

		expect(scored.scores[0]?.costUsd).toBeUndefined();
	});

	it("uses each artifact's own adapter on a routed run", () => {
		const seen: string[] = [];
		const routed = extracted({
			inputClass: "large-photo",
			decision: "measured",
			adapter: "actually-ran-this",
			adapterVersion: "v1",
			model: "m2",
			prep: "cropped",
		});

		const scored = scoreArtifacts(
			{ ...manifest, adapter: "routed" },
			[routed],
			goldById,
			(id) => {
				seen.push(id);
				return adapter(id);
			},
		);

		// "routed" is not a registry adapter at all: resolving per artifact is
		// the only reason this run is scoreable.
		expect(seen).toEqual(["actually-ran-this"]);
		expect(scored.routes.get("r1")?.prep).toBe("cropped");
	});

	it("applies the routed adapter's own scoring conventions, not the manifest's", () => {
		const routed = extracted({
			inputClass: "large-photo",
			decision: "measured",
			adapter: "doc-parser",
			adapterVersion: "v1",
			model: "m2",
			prep: "raw",
		});

		const scored = scoreArtifacts(
			{ ...manifest, adapter: "routed" },
			[routed],
			goldById,
			(id) =>
				adapter(id, {
					notAttemptedFields: ["taxClass", "ean"],
					dateGranularity: "day",
				}),
		);

		expect(scored.summary.notAttempted).toContain("taxClass");
		expect(scored.scores[0]?.notAttempted).toContain("ean");
	});

	it("names the adapter it could not find rather than failing anonymously", () => {
		expect(() =>
			scoreArtifacts(
				{ ...manifest, adapter: "routed" },
				[extracted()],
				goldById,
				() => undefined,
			),
		).toThrow(/unknown adapter "routed"/);
	});

	it("counts skipped artifacts without trying to score them", () => {
		const scored = scoreArtifacts(
			manifest,
			[
				extracted(),
				{
					receiptId: "r2",
					repeat: 0,
					status: "skipped",
					reason: "adapter does not accept a pdf",
				},
			],
			goldById,
			(id) => adapter(id),
		);

		expect(scored.skippedCount).toBe(1);
		expect(scored.scores).toHaveLength(1);
	});
});

describe("scoreRepeats", () => {
	const golds = new Map<string, GoldEntry>([
		["r1", goldEntry("r1", simpleReceipt())],
		["r2", goldEntry("r2", simpleReceipt())],
	]);

	function at(
		repeat: number,
		receiptId: string,
		receipt: CanonicalReceipt,
	): RunArtifact {
		return {
			receiptId,
			repeat,
			status: "extracted",
			result: { raw: {}, receipt, latencyMs: 5 },
		};
	}

	const skippedAt = (repeat: number, receiptId: string): RunArtifact => ({
		receiptId,
		repeat,
		status: "skipped",
		reason: "adapter does not accept this input",
	});

	const score = (artifacts: RunArtifact[], options?: { intersect?: boolean }) =>
		scoreRepeats(
			manifest,
			artifacts,
			golds,
			options,
			(id) => adapter(id),
			pricing,
		);

	it("scores each repeat independently and summarises mean, spread and n", () => {
		const perfect = simpleReceipt();
		const scored = score([
			at(0, "r1", perfect),
			at(1, "r1", dropLine(perfect, 1)),
			at(2, "r1", perfect),
		]);

		expect(scored.repeats).toHaveLength(3);
		expect(scored.repeatSummary.n).toBe(3);

		const exact = scored.repeatSummary.byMetric.receiptExactRate;
		// per-repeat receiptExactRate is 1, 0, 1
		expect(exact.mean).toBeCloseTo(2 / 3);
		expect(exact.min).toBe(0);
		expect(exact.max).toBe(1);
		expect(exact.spread).toBe(1);

		// per-repeat droppedLineRate is 0, 1/3, 0
		expect(scored.repeatSummary.byMetric.droppedLineRate.spread).toBeCloseTo(
			1 / 3,
		);
	});

	it("a single-repeat run has n 1, spread 0, and a mean equal to that repeat", () => {
		const scored = score([at(0, "r1", simpleReceipt())]);

		expect(scored.repeatSummary.n).toBe(1);
		const f1 = scored.repeatSummary.byMetric.lineF1;
		expect(f1.spread).toBe(0);
		expect(f1.mean).toBe(scored.repeats[0].summary.overall.lineF1);
		// the top-level fields mirror repeat 0
		expect(scored.scores).toBe(scored.repeats[0].scores);
		expect(scored.intersect).toBeNull();
	});

	it("throws, naming the differing receipts, when repeats scored different sets", () => {
		expect(() =>
			score([
				at(0, "r1", simpleReceipt()),
				at(0, "r2", simpleReceipt()),
				at(1, "r1", simpleReceipt()),
			]),
		).toThrow(/different receipts in different repeats[\s\S]*r2/);
	});

	it("counts a receipt as mismatched when one repeat skipped it and another scored it", () => {
		expect(() =>
			score([
				at(0, "r1", simpleReceipt()),
				at(0, "r2", simpleReceipt()),
				at(1, "r1", simpleReceipt()),
				skippedAt(1, "r2"),
			]),
		).toThrow(/different receipts in different repeats[\s\S]*r2/);
	});

	it("--intersect with no receipt common to every repeat fails loudly", () => {
		expect(() =>
			score([at(0, "r1", simpleReceipt()), at(1, "r2", simpleReceipt())], {
				intersect: true,
			}),
		).toThrow(/no receipt scored in every one of its 2 repeats/);
	});

	it("--intersect scores the common subset and records the exclusions", () => {
		const scored = score(
			[
				at(0, "r1", simpleReceipt()),
				at(0, "r2", simpleReceipt()),
				at(1, "r1", simpleReceipt()),
			],
			{ intersect: true },
		);

		expect(scored.intersect).toEqual({
			excluded: ["r2"],
			commonReceiptCount: 1,
		});
		expect(scored.repeatSummary.n).toBe(2);
		for (const repeat of scored.repeats) {
			expect(repeat.scores.map((s) => s.receiptId)).toEqual(["r1"]);
		}
	});

	it("never touches the test-split counter, even for a test-split manifest", () => {
		const before = existsSync(TEST_TOUCHES_PATH)
			? readFileSync(TEST_TOUCHES_PATH, "utf-8")
			: null;

		scoreRepeats(
			{ ...manifest, split: "test", testTouchCount: 1 },
			[at(0, "r1", simpleReceipt())],
			golds,
			{},
			(id) => adapter(id),
			pricing,
		);

		const after = existsSync(TEST_TOUCHES_PATH)
			? readFileSync(TEST_TOUCHES_PATH, "utf-8")
			: null;
		expect(after).toBe(before);
	});
});
