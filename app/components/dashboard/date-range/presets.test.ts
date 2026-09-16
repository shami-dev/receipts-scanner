import { describe, expect, it } from "vitest";
import { buildRangeButtonLabel } from "./presets";

describe("buildRangeButtonLabel", () => {
	it("prefixes a preset's own name onto its resolved label when they differ", () => {
		expect(buildRangeButtonLabel("3months", "Jun 1 – Aug 31, 2026")).toBe(
			"Last 3 months · Jun 1 – Aug 31, 2026",
		);
	});

	it("shows current-month and last-month as just their preset name, no resolved date", () => {
		expect(buildRangeButtonLabel("current-month", "September 2026")).toBe(
			"This month",
		);
		expect(buildRangeButtonLabel("last-month", "August 2026")).toBe(
			"Last month",
		);
	});

	it("does not duplicate a preset whose resolved label already names itself", () => {
		expect(buildRangeButtonLabel("last-30-days", "Last 30 days")).toBe(
			"Last 30 days",
		);
		expect(buildRangeButtonLabel("3months", "Last 3 months")).toBe(
			"Last 3 months",
		);
		expect(buildRangeButtonLabel("6months", "Last 6 months")).toBe(
			"Last 6 months",
		);
		expect(buildRangeButtonLabel("12months", "Last 12 months")).toBe(
			"Last 12 months",
		);
		expect(buildRangeButtonLabel("year-to-date", "Year to date")).toBe(
			"Year to date",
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
