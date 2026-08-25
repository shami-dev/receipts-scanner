import { describe, expect, it } from "vitest";
import type { ExtractionAdapter } from "../adapters/types";
import type { PreparedInput } from "../prep";
import type { ReceiptSource } from "../runner";
import { balancedReceipt, baseConfig, fakeAdapter } from "./fixtures";
import { resolveStrategy, runOneWithStrategy } from "./run";
import type { StrategySpec } from "./types";

const loadTemplate = (file: string) => `TEMPLATE(${file})`;
const registry = (...adapters: ExtractionAdapter[]) => {
	return (id: string) => adapters.find((adapter) => adapter.id === id);
};

const primary = fakeAdapter();
const deps = { getAdapter: registry(primary), loadTemplate };

describe("resolveStrategy", () => {
	it("refuses the single control, which does not go through this layer", () => {
		expect(() =>
			resolveStrategy(primary, "fake-model", { name: "single" }, deps),
		).toThrow(/does not go through the strategy layer/);
	});

	it("records the repair template's hash, not a per-receipt prompt's", () => {
		const resolved = resolveStrategy(
			primary,
			"fake-model",
			{ name: "reconcile-repair", maxRounds: 2 },
			deps,
		);
		expect(resolved.promptFile).toBe("prompts/repair.v1.md");
		expect(resolved.promptHash).toMatch(/^[0-9a-f]{12}$/);
		expect(resolved.extraTargets).toEqual([]);
	});

	it("refuses more repair rounds than the plan allows", () => {
		expect(() =>
			resolveStrategy(
				primary,
				"fake-model",
				{ name: "reconcile-repair", maxRounds: 3 },
				deps,
			),
		).toThrow(/maxRounds/);
	});

	it("refuses an even vote, which has no majority", () => {
		expect(() =>
			resolveStrategy(
				primary,
				"fake-model",
				{ name: "self-consistency", k: 4 },
				deps,
			),
		).toThrow(/odd/);
	});

	it("refuses a strategy on an adapter that takes no prompt", () => {
		const docParser = fakeAdapter({ id: "doc", usesPrompt: false });
		expect(() =>
			resolveStrategy(
				docParser,
				"prebuilt-receipt",
				{ name: "reconcile-repair", maxRounds: 1 },
				{ getAdapter: registry(docParser), loadTemplate },
			),
		).toThrow(/takes no prompt/);
	});

	it("names the second config as an extra target to preflight", () => {
		const second = fakeAdapter({ id: "second", requiredEnv: ["SECOND_KEY"] });
		const spec: StrategySpec = {
			name: "two-model-arbitrate",
			second: { adapter: "second", model: "second-model" },
		};
		const resolved = resolveStrategy(primary, "fake-model", spec, {
			getAdapter: registry(primary, second),
			loadTemplate,
		});

		expect(resolved.promptFile).toBe("prompts/arbitrate.v1.md");
		expect(resolved.extraTargets).toEqual([
			{ adapter: second, model: "second-model" },
		]);
	});

	it("refuses an unknown second adapter", () => {
		expect(() =>
			resolveStrategy(
				primary,
				"fake-model",
				{
					name: "two-model-arbitrate",
					second: { adapter: "nope", model: "m" },
				},
				deps,
			),
		).toThrow(/unknown adapter "nope"/);
	});

	it("refuses arbitration between two configs that score under different conventions", () => {
		const netOnly = fakeAdapter({
			id: "net-only",
			discountConvention: "net-only",
		});
		expect(() =>
			resolveStrategy(
				primary,
				"fake-model",
				{
					name: "two-model-arbitrate",
					second: { adapter: "net-only", model: "m" },
				},
				{ getAdapter: registry(primary, netOnly), loadTemplate },
			),
		).toThrow(/discount convention/);
	});

	it("refuses a second config that is the primary config", () => {
		expect(() =>
			resolveStrategy(
				primary,
				"fake-model",
				{
					name: "two-model-arbitrate",
					second: { adapter: "fake", model: "fake-model" },
				},
				deps,
			),
		).toThrow(/arbitrate against itself/);
	});
});

describe("runOneWithStrategy", () => {
	const source: ReceiptSource = {
		id: "2026-01-01_loja_001",
		strata: ["photo", "short"],
		file: "2026-01-01_loja_001.jpg",
		bytes: new Uint8Array([1, 2, 3]),
	};
	const imageInput: PreparedInput = {
		kind: "image",
		bytes: new Uint8Array([1]),
		mime: "image/jpeg",
	};

	it("stamps the strategy record on the artifact and re-preps nothing new between rounds", async () => {
		let preps = 0;
		let extracts = 0;
		const adapter = fakeAdapter({
			extract: async () => {
				extracts += 1;
				return {
					raw: {},
					receipt: balancedReceipt(),
					usage: { inputTokens: 10, outputTokens: 1, costUsd: 0.001 },
					latencyMs: 1,
				};
			},
		});
		const strategy = resolveStrategy(
			adapter,
			"fake-model",
			{ name: "self-consistency", k: 3 },
			{ getAdapter: registry(adapter), loadTemplate },
		);

		const artifact = await runOneWithStrategy(
			adapter,
			source,
			"raw",
			baseConfig,
			strategy,
			0,
			{
				prepareFn: async () => {
					preps += 1;
					return imageInput;
				},
			},
		);

		expect(artifact.status).toBe("extracted");
		expect(artifact.strategy?.name).toBe("self-consistency");
		expect(artifact.strategy?.calls).toHaveLength(3);
		expect(extracts).toBe(3);
		// One prepare per attempt is by design — every step of prep is
		// content-addressed cached, so the repeats cost nothing but a lookup.
		expect(preps).toBe(3);
	});

	it("carries a skip through as a skipped artifact", async () => {
		const adapter = fakeAdapter({ accepts: () => false });
		const strategy = resolveStrategy(
			adapter,
			"fake-model",
			{ name: "reconcile-repair", maxRounds: 2 },
			{ getAdapter: registry(adapter), loadTemplate },
		);

		const artifact = await runOneWithStrategy(
			adapter,
			source,
			"raw",
			baseConfig,
			strategy,
			0,
			{ prepareFn: async () => imageInput },
		);

		expect(artifact.status).toBe("skipped");
		if (artifact.status === "skipped") {
			expect(artifact.reason).toContain("does not accept");
		}
	});
});
