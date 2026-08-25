import { describe, expect, it } from "vitest";
import { isFloatingAlias, unpinnedReason } from "./floating-alias";
import type { ExtractionAdapter } from "./types";

function adapter(
	overrides: Partial<ExtractionAdapter> = {},
): ExtractionAdapter {
	return {
		id: "test",
		version: "v1",
		pipeline: "a fake adapter, for tests",
		requiredEnv: [],
		discountConvention: "gross-and-discount",
		accepts: () => true,
		extract: async () => {
			throw new Error("not called");
		},
		...overrides,
	};
}

describe("isFloatingAlias", () => {
	it("flags a bare model name with no snapshot date", () => {
		expect(isFloatingAlias("gpt-4o")).toBe(true);
		expect(isFloatingAlias("gpt-4o-mini")).toBe(true);
	});

	it("flags a *-latest alias", () => {
		expect(isFloatingAlias("gpt-4o-latest")).toBe(true);
	});

	it("flags a dateless variant like o4-mini", () => {
		expect(isFloatingAlias("o4-mini")).toBe(true);
	});

	it("accepts a dated snapshot as pinned", () => {
		expect(isFloatingAlias("gpt-4o-2024-11-20")).toBe(false);
		expect(isFloatingAlias("gpt-4o-mini-2024-07-18")).toBe(false);
	});

	it("does not mistake a date-shaped substring in the middle of a name for a trailing snapshot", () => {
		expect(isFloatingAlias("gpt-4o-2024-11-20-preview")).toBe(true);
	});
});

describe("isFloatingAlias on Anthropic-shaped ids", () => {
	it("accepts a compact YYYYMMDD snapshot as pinned", () => {
		expect(isFloatingAlias("claude-opus-4-1-20250805")).toBe(false);
	});

	it("still flags a dateless Anthropic alias", () => {
		expect(isFloatingAlias("claude-opus-4-1")).toBe(true);
		expect(isFloatingAlias("claude-3-5-sonnet-latest")).toBe(true);
	});

	it("does not mistake an 8-digit run of other digits mid-name for a snapshot", () => {
		expect(isFloatingAlias("claude-20250805-preview")).toBe(true);
	});
});

describe("unpinnedReason", () => {
	it("falls back to the snapshot-date rule for an adapter that declares nothing", () => {
		expect(unpinnedReason(adapter(), "gpt-4o-2024-11-20")).toBeNull();
		expect(unpinnedReason(adapter(), "gpt-4o")).toMatch(/floating alias/);
	});

	it("lets an adapter replace the rule with its own service's versioning", () => {
		const azureish = adapter({
			unpinnedReason: (model) =>
				model.includes("@") ? null : "no API version",
		});
		expect(unpinnedReason(azureish, "prebuilt-receipt@2024-11-30")).toBeNull();
		// A snapshot-shaped name is not automatically pinned for such an adapter.
		expect(unpinnedReason(azureish, "prebuilt-receipt-2024-11-30")).toBe(
			"no API version",
		);
	});
});
