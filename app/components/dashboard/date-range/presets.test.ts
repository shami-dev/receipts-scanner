import { describe, expect, it } from "vitest";
import { buildRangeButtonLabel } from "./presets";

describe("buildRangeButtonLabel", () => {
	it("prefixes a preset's own name onto its resolved label", () => {
		expect(buildRangeButtonLabel("last-month", "August 2026")).toBe(
			"Last month · August 2026",
		);
	});

	it("overrides all-time with the short label, ignoring the long one", () => {
		expect(
			buildRangeButtonLabel("all-time", "First receipt 1 Jan 2026 — 8 months"),
		).toBe("All time");
	});

	it("falls back to the resolved label for custom, which has no preset", () => {
		const label = "Mar 1, 2024 – May 31, 2024";
		expect(buildRangeButtonLabel("custom", label)).toBe(label);
	});

	it("falls back to the resolved label for an unrecognised range id", () => {
		expect(buildRangeButtonLabel("bogus", "Some label")).toBe("Some label");
	});
});
