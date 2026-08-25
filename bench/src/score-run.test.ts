import { describe, expect, it } from "vitest";
import type { AdapterUsage, ExtractionAdapter } from "./adapters/types";
import type { RunManifest } from "./manifest";
import type { PricingTable } from "./pricing";
import type { RunArtifact } from "./runner";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import type { GoldEntry } from "./score/receipt";
import { scoreArtifacts } from "./score-run";
import type { StrategyRecord } from "./strategy/types";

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
