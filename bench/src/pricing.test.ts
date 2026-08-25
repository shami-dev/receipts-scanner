import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	costUsdFor,
	costUsdForPages,
	formatSpend,
	loadPricing,
	type PricingTable,
	summarizeSpend,
} from "./pricing";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bench-pricing-test-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const table: PricingTable = {
	retrievedAt: "2026-01-01",
	source: "test fixture",
	models: {
		"gpt-4o-2024-11-20": { inputPerMTokUsd: 2.5, outputPerMTokUsd: 10 },
		"prebuilt-receipt@2024-11-30": { perPageUsd: 0.01 },
	},
};

describe("loadPricing", () => {
	it("reads and parses the pinned pricing.json shipped with the package", () => {
		const pricing = loadPricing();
		expect(pricing.models["gpt-4o-2024-11-20"]).toBeDefined();
		expect(typeof pricing.retrievedAt).toBe("string");
	});

	it("reads an arbitrary pricing file at a given path", () => {
		const path = join(dir, "pricing.json");
		writeFileSync(path, JSON.stringify(table));
		expect(loadPricing(path)).toEqual(table);
	});
});

describe("costUsdFor", () => {
	it("computes cost from input/output token counts for a priced model", () => {
		expect(costUsdFor(table, "gpt-4o-2024-11-20", 1_000_000, 1_000_000)).toBe(
			12.5,
		);
	});

	it("returns undefined for a model with no pinned entry", () => {
		expect(costUsdFor(table, "some-unpriced-model", 100, 100)).toBeUndefined();
	});

	it("returns undefined when token counts are missing", () => {
		expect(
			costUsdFor(table, "gpt-4o-2024-11-20", undefined, 100),
		).toBeUndefined();
		expect(
			costUsdFor(table, "gpt-4o-2024-11-20", 100, undefined),
		).toBeUndefined();
	});
});

describe("summarizeSpend", () => {
	it("separates priced responses from unpriced ones", () => {
		const spend = summarizeSpend([0.01, undefined, 0.02, undefined]);
		expect(spend).toEqual({
			knownUsd: 0.03,
			pricedCount: 2,
			unpricedCount: 2,
		});
	});
});

describe("formatSpend", () => {
	it("reports a plain total when every response was priced", () => {
		expect(formatSpend(summarizeSpend([0.5, 0.25]), "gpt-4o-2024-11-20")).toBe(
			"~$0.7500 spent",
		);
	});

	it("never prints $0 for a run whose model has no pinned price", () => {
		const line = formatSpend(
			summarizeSpend([undefined, undefined]),
			"gpt-5.5-2026-04-23",
		);

		expect(line).not.toContain("$0");
		expect(line).toContain("spend unknown");
		expect(line).toContain("gpt-5.5-2026-04-23");
	});

	it("says how much is known and how much is not on a mixed run", () => {
		const line = formatSpend(summarizeSpend([0.5, undefined]), "some-model");

		expect(line).toContain("~$0.5000");
		expect(line).toContain("1 unpriced");
	});
});

describe("costUsdForPages", () => {
	it("prices a doc parser by the pages it billed", () => {
		expect(
			costUsdForPages(table, "prebuilt-receipt@2024-11-30", 3),
		).toBeCloseTo(0.03);
	});

	it("returns undefined for an unpriced model or an unreported page count", () => {
		expect(costUsdForPages(table, "analyze-expense", 1)).toBeUndefined();
		expect(
			costUsdForPages(table, "prebuilt-receipt@2024-11-30", undefined),
		).toBeUndefined();
	});

	it("refuses to price a per-token model per page, and vice versa", () => {
		// The two shapes are not interchangeable, and a wrong number here would
		// be worse than no number: it would feed the accuracy-per-euro table.
		expect(costUsdForPages(table, "gpt-4o-2024-11-20", 1)).toBeUndefined();
		expect(
			costUsdFor(table, "prebuilt-receipt@2024-11-30", 1000, 1000),
		).toBeUndefined();
	});
});
