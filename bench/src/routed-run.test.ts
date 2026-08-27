import { describe, expect, it } from "vitest";
import type {
	AdapterResult,
	ExtractionAdapter,
	RunConfig,
} from "./adapters/types";
import type { PreparedInput } from "./prep";
import {
	classifySource,
	preflightRouted,
	runAllRouted,
	runOneRouted,
} from "./routed-run";
import {
	parseRoutingTable,
	ROUTING_TABLE_VERSION,
	type RoutingTable,
} from "./routing";
import type { ReceiptSource } from "./runner";

const fallbackTarget = {
	adapter: "fallback-adapter",
	model: "fallback-model",
	prep: "raw" as const,
};

function makeTable(
	routes: Record<string, { adapter: string; model: string; prep: string }>,
): RoutingTable {
	return parseRoutingTable({
		version: ROUTING_TABLE_VERSION,
		derivedFrom: {
			split: "dev",
			primaryMetric: "lineF1",
			runIds: ["r"],
			corpusHash: "abc",
			generatedAt: "2026-08-25T00:00:00.000Z",
		},
		objectives: {
			accuracy: { routes, fallback: fallbackTarget },
			"accuracy-per-euro": { routes, fallback: fallbackTarget },
		},
	});
}

type Call = { adapterId: string; model: string; width?: number };

function fakeAdapter(
	id: string,
	calls: Call[],
	overrides: Partial<ExtractionAdapter> = {},
): ExtractionAdapter {
	return {
		id,
		version: "v1",
		pipeline: "a fake adapter, for tests",
		requiredEnv: [],
		discountConvention: "gross-and-discount",
		accepts: () => true,
		async extract(
			input: PreparedInput,
			config: RunConfig,
		): Promise<AdapterResult> {
			calls.push({ adapterId: id, model: config.model, width: input.width });
			return { raw: {}, receipt: null, latencyMs: 1 };
		},
		...overrides,
	};
}

const source: ReceiptSource = {
	id: "r1",
	strata: ["photo"],
	file: "r1.jpg",
	bytes: new Uint8Array([1, 2, 3]),
};

/**
 * A prep double that reports the dimensions of whichever prep it was asked
 * for, so a test can tell which prep actually ran — and that classification
 * read `raw` rather than the routed prep.
 */
function fakePrepare(prepWidths: Record<string, number>) {
	const seen: string[] = [];
	const prepareFn = async (
		_source: { file: string; bytes: Uint8Array },
		prepName: string,
	): Promise<PreparedInput> => {
		seen.push(prepName);
		return {
			kind: "image",
			bytes: new Uint8Array([1]),
			mime: "image/jpeg",
			width: prepWidths[prepName] ?? 4000,
			height: 5000,
		};
	};
	return { prepareFn: prepareFn as never, seen };
}

describe("classifySource", () => {
	it("classifies from the raw prep, never the routed one", async () => {
		const { prepareFn, seen } = fakePrepare({ raw: 4000 });
		const inputClass = await classifySource(source, { prepareFn });

		expect(seen).toEqual(["raw"]);
		expect(inputClass).toBe("large-photo");
	});
});

describe("runOneRouted", () => {
	it("dispatches to the adapter, model and prep the table names", async () => {
		const calls: Call[] = [];
		const routed = fakeAdapter("routed-to", calls);
		const table = makeTable({
			"large-photo": { adapter: "routed-to", model: "chosen", prep: "cropped" },
		});
		const { prepareFn, seen } = fakePrepare({ raw: 4000, cropped: 1500 });

		const artifact = await runOneRouted(source, table, "accuracy", 0, {
			getAdapter: () => routed,
			makeRunConfig: (_adapter, target) => ({
				model: target.model,
				prompt: "p",
				promptHash: "h",
			}),
			prepareFn,
		});

		expect(seen).toEqual(["raw", "cropped"]);
		expect(calls).toEqual([
			{ adapterId: "routed-to", model: "chosen", width: 1500 },
		]);
		expect(artifact.route).toEqual({
			inputClass: "large-photo",
			decision: "measured",
			adapter: "routed-to",
			adapterVersion: "v1",
			model: "chosen",
			prep: "cropped",
		});
	});

	it("records a fallback as a fallback rather than as a measured choice", async () => {
		const calls: Call[] = [];
		const table = makeTable({});
		const { prepareFn } = fakePrepare({ raw: 4000 });

		const artifact = await runOneRouted(source, table, "accuracy", 0, {
			getAdapter: () => fakeAdapter("fallback-adapter", calls),
			makeRunConfig: (_a, target) => ({
				model: target.model,
				prompt: null,
				promptHash: null,
			}),
			prepareFn,
		});

		expect(artifact.route?.decision).toBe("fallback");
		expect(artifact.route?.model).toBe("fallback-model");
	});

	it("stamps the route onto a skipped artifact too", async () => {
		const calls: Call[] = [];
		const refuses = fakeAdapter("refuses", calls, { accepts: () => false });
		const table = makeTable({
			"large-photo": { adapter: "refuses", model: "m", prep: "raw" },
		});
		const { prepareFn } = fakePrepare({ raw: 4000 });

		const artifact = await runOneRouted(source, table, "accuracy", 0, {
			getAdapter: () => refuses,
			makeRunConfig: (_a, target) => ({
				model: target.model,
				prompt: null,
				promptHash: null,
			}),
			prepareFn,
		});

		expect(artifact.status).toBe("skipped");
		expect(artifact.route?.adapter).toBe("refuses");
		expect(calls).toEqual([]);
	});

	it("throws a named error when the table points at an adapter that is gone", async () => {
		const table = makeTable({
			"large-photo": { adapter: "deleted", model: "m", prep: "raw" },
		});
		const { prepareFn } = fakePrepare({ raw: 4000 });

		await expect(
			runOneRouted(source, table, "accuracy", 0, {
				getAdapter: () => undefined,
				makeRunConfig: (_a, target) => ({
					model: target.model,
					prompt: null,
					promptHash: null,
				}),
				prepareFn,
			}),
		).rejects.toThrow(/unknown adapter "deleted"/);
	});
});

describe("runAllRouted", () => {
	it("runs every receipt for every repeat", async () => {
		const calls: Call[] = [];
		const table = makeTable({});
		const { prepareFn } = fakePrepare({ raw: 4000 });

		const artifacts = await runAllRouted(
			[source, { ...source, id: "r2" }],
			table,
			"accuracy",
			2,
			{
				getAdapter: () => fakeAdapter("fallback-adapter", calls),
				makeRunConfig: (_a, target) => ({
					model: target.model,
					prompt: null,
					promptHash: null,
				}),
				prepareFn,
			},
		);

		expect(artifacts).toHaveLength(4);
		expect(artifacts.map((a) => `${a.receiptId}:${a.repeat}`)).toEqual([
			"r1:0",
			"r1:1",
			"r2:0",
			"r2:1",
		]);
	});
});

describe("preflightRouted", () => {
	const table = makeTable({
		"large-photo": { adapter: "needs-key", model: "m", prep: "raw" },
	});

	it("lists every distinct target including the fallback", () => {
		const preflight = preflightRouted(
			table,
			"accuracy",
			(id) => fakeAdapter(id, []),
			() => null,
			{},
		);
		expect(preflight.targets).toEqual([
			"fallback-adapter:fallback-model:raw",
			"needs-key:m:raw",
		]);
	});

	it("reports a missing key before any call is made", () => {
		const preflight = preflightRouted(
			table,
			"accuracy",
			(id) =>
				fakeAdapter(id, [], {
					requiredEnv: id === "needs-key" ? ["SOME_KEY"] : [],
				}),
			() => null,
			{},
		);
		expect(preflight.missingEnv).toEqual([
			{ target: "needs-key:m:raw", keys: ["SOME_KEY"] },
		]);
	});

	it("reports an unpinned target and an adapter the registry has lost", () => {
		const preflight = preflightRouted(
			table,
			"accuracy",
			(id) => (id === "needs-key" ? fakeAdapter(id, []) : undefined),
			(_adapter, model) => (model === "m" ? "model is a floating alias" : null),
			{},
		);
		expect(preflight.unknownAdapters).toEqual(["fallback-adapter"]);
		expect(preflight.unpinned).toEqual([
			{ target: "needs-key:m:raw", reason: "model is a floating alias" },
		]);
	});
});
