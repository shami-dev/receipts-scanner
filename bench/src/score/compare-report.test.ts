import { describe, expect, it } from "vitest";
import { pairedBootstrap } from "./compare";
import { renderComparisonReport } from "./compare-report";

describe("renderComparisonReport", () => {
	it("says the corpus cannot resolve a comparison whose CI straddles zero", () => {
		const pairs = [
			{ receiptId: "r1", a: 0, b: 1 },
			{ receiptId: "r2", a: 1, b: 0 },
		];
		const comparison = pairedBootstrap(pairs, { iterations: 200 });
		const markdown = renderComparisonReport(comparison, pairs, {
			configA: "openai-vision:gpt-4o-2024-11-20:raw",
			configB: "anthropic-vision:claude-opus-4-5-20251101:raw",
			metric: "receiptExact",
			split: "dev",
		});

		expect(markdown).toContain("cannot** resolve");
		expect(markdown).not.toContain("r1");
	});

	it("states the metric and repeats per side once either side has repeats", () => {
		const pairs = [{ receiptId: "r1", a: 0.933, b: 0.8 }];
		const comparison = pairedBootstrap(pairs, { iterations: 50 });
		const markdown = renderComparisonReport(comparison, pairs, {
			configA: "a",
			configB: "b",
			metric: "lineF1",
			split: "dev",
			repeatsA: 3,
			repeatsB: 3,
		});

		expect(markdown).toContain("metric: `lineF1`");
		expect(markdown).toContain("repeats per side: A 3× · B 3×");
		// float cells round to 3 dp; integer cells (receiptExact) stay integers
		expect(markdown).toContain("| 0.933 | 0.800 | -0.133 |");
	});

	it("omits the repeats line for a single-repeat comparison (byte-compat)", () => {
		const pairs = [{ receiptId: "r1", a: 1, b: 0 }];
		const markdown = renderComparisonReport(
			pairedBootstrap(pairs, { iterations: 50 }),
			pairs,
			{ configA: "a", configB: "b", metric: "receiptExact", split: "dev" },
		);
		expect(markdown).not.toContain("repeats per side");
		expect(markdown).toContain("| 1 | 0 | -1 |");
	});

	it("anonymizes every receipt id in the per-receipt table", () => {
		const pairs = [{ receiptId: "2026-01-01_store_001", a: 1, b: 1 }];
		const comparison = pairedBootstrap(pairs, { iterations: 50 });
		const markdown = renderComparisonReport(comparison, pairs, {
			configA: "a",
			configB: "b",
			metric: "receiptExact",
			split: "dev",
		});

		expect(markdown).not.toContain("2026-01-01_store_001");
	});
});
