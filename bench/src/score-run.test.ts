import { describe, expect, it } from "vitest";
import type { ExtractionAdapter } from "./adapters/types";
import type { RunManifest } from "./manifest";
import type { RunArtifact } from "./runner";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import type { GoldEntry } from "./score/receipt";
import { scoreArtifacts } from "./score-run";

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

function extracted(route?: RunArtifact["route"]): RunArtifact {
	return {
		receiptId: "r1",
		repeat: 0,
		status: "extracted",
		result: { raw: {}, receipt: gold.truth, latencyMs: 5 },
		route,
	};
}

describe("scoreArtifacts", () => {
	it("uses the manifest's adapter when an artifact records no route", () => {
		const seen: string[] = [];
		const scored = scoreArtifacts(manifest, [extracted()], goldById, (id) => {
			seen.push(id);
			return adapter(id);
		});

		expect(seen).toEqual(["manifest-adapter"]);
		expect(scored.scores).toHaveLength(1);
		expect(scored.routes.size).toBe(0);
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
