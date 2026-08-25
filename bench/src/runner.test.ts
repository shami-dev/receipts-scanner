import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExtractionAdapter, RunConfig } from "./adapters/types";
import type { PreparedInput } from "./prep";
import {
	type ReceiptSource,
	readArtifacts,
	runAll,
	runOneReceipt,
	writeArtifact,
} from "./runner";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bench-runner-test-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const runConfig: RunConfig = {
	model: "fake-model",
	prompt: "p",
	promptHash: "abc",
};

function fakeAdapter(
	overrides: Partial<ExtractionAdapter> = {},
): ExtractionAdapter {
	return {
		id: "fake",
		version: "v1",
		pipeline: "a fake adapter, for tests",
		requiredEnv: [],
		discountConvention: "gross-and-discount",
		accepts: () => true,
		extract: async () => ({ raw: {}, receipt: null, latencyMs: 1 }),
		...overrides,
	};
}

function fakePrepareFn(input: PreparedInput) {
	return async () => input;
}

const imageInput: PreparedInput = {
	kind: "image",
	bytes: new Uint8Array([1]),
	mime: "image/jpeg",
};

const source: ReceiptSource = {
	id: "2026-01-01_loja_001",
	strata: ["photo", "short"],
	file: "2026-01-01_loja_001.jpg",
	bytes: new Uint8Array([1, 2, 3]),
};

describe("runOneReceipt", () => {
	it("skips when the adapter does not accept the prepared input, without calling extract", async () => {
		let extractCalls = 0;
		const adapter = fakeAdapter({
			accepts: () => false,
			extract: async () => {
				extractCalls += 1;
				return { raw: {}, receipt: null, latencyMs: 1 };
			},
		});
		const outcome = await runOneReceipt(adapter, source, "raw", runConfig, 0, {
			prepareFn: fakePrepareFn(imageInput),
		});
		expect(outcome.status).toBe("skipped");
		expect(extractCalls).toBe(0);
		if (outcome.status === "skipped") {
			expect(outcome.reason).toContain("fake");
		}
	});

	it("calls extract and wraps its result when the adapter accepts the input", async () => {
		const adapter = fakeAdapter({
			extract: async (input) => ({
				raw: { echo: input.mime },
				receipt: null,
				latencyMs: 42,
			}),
		});
		const outcome = await runOneReceipt(adapter, source, "raw", runConfig, 2, {
			prepareFn: fakePrepareFn(imageInput),
		});
		expect(outcome.status).toBe("extracted");
		expect(outcome.repeat).toBe(2);
		expect(outcome.receiptId).toBe(source.id);
		if (outcome.status === "extracted") {
			expect(outcome.result.latencyMs).toBe(42);
		}
	});

	it("passes the prep name and cache/prep deps through to the injected prepare function", async () => {
		let seenPrepName: string | undefined;
		const adapter = fakeAdapter();
		await runOneReceipt(adapter, source, "downscale-fit", runConfig, 0, {
			prepareFn: async (_src, prepName) => {
				seenPrepName = prepName;
				return imageInput;
			},
		});
		expect(seenPrepName).toBe("downscale-fit");
	});
});

describe("runOneReceipt with a tiled input", () => {
	const tileA: PreparedInput = {
		kind: "image",
		bytes: new Uint8Array([10]),
		mime: "image/jpeg",
		width: 100,
		height: 200,
	};
	const tileB: PreparedInput = {
		kind: "image",
		bytes: new Uint8Array([20]),
		mime: "image/jpeg",
		width: 100,
		height: 200,
	};
	const tiledInput: PreparedInput = {
		kind: "image",
		bytes: new Uint8Array([1, 2, 3]),
		mime: "image/jpeg",
		width: 100,
		height: 350,
		tiles: [tileA, tileB],
	};

	it("calls extract once per tile and merges the results, never calling extract on the whole image", async () => {
		const seenInputs: PreparedInput[] = [];
		const adapter = fakeAdapter({
			extract: async (input) => {
				seenInputs.push(input);
				return {
					raw: { echo: [...input.bytes] },
					receipt: null,
					latencyMs: 10,
				};
			},
		});
		const outcome = await runOneReceipt(
			adapter,
			source,
			"tiled",
			runConfig,
			0,
			{
				prepareFn: fakePrepareFn(tiledInput),
			},
		);
		expect(outcome.status).toBe("extracted");
		expect(seenInputs).toEqual([tileA, tileB]);
		if (outcome.status === "extracted") {
			expect(outcome.result.latencyMs).toBe(20);
		}
	});

	it("treats a single-tile input (an image that fit in one strip) as an ordinary single call", async () => {
		let extractCalls = 0;
		const adapter = fakeAdapter({
			extract: async () => {
				extractCalls += 1;
				return { raw: {}, receipt: null, latencyMs: 5 };
			},
		});
		await runOneReceipt(adapter, source, "tiled", runConfig, 0, {
			prepareFn: fakePrepareFn(imageInput),
		});
		expect(extractCalls).toBe(1);
	});

	it("skips only the tiles the adapter declines, still merging the accepted ones", async () => {
		const seenWidths: (number | undefined)[] = [];
		const adapter = fakeAdapter({
			accepts: (input) => input.bytes[0] !== 10,
			extract: async (input) => {
				seenWidths.push(input.width);
				return { raw: {}, receipt: null, latencyMs: 1 };
			},
		});
		const outcome = await runOneReceipt(
			adapter,
			source,
			"tiled",
			runConfig,
			0,
			{
				prepareFn: fakePrepareFn(tiledInput),
			},
		);
		expect(outcome.status).toBe("extracted");
		expect(seenWidths).toEqual([100]);
	});

	it("skips the whole receipt when the adapter accepts none of its tiles", async () => {
		const adapter = fakeAdapter({ accepts: () => false });
		const outcome = await runOneReceipt(
			adapter,
			source,
			"tiled",
			runConfig,
			0,
			{
				prepareFn: fakePrepareFn(tiledInput),
			},
		);
		expect(outcome.status).toBe("skipped");
		if (outcome.status === "skipped") {
			expect(outcome.reason).toContain("2 tile(s)");
		}
	});
});

describe("runAll", () => {
	it("produces one outcome per (receipt, repeat), in order", async () => {
		const adapter = fakeAdapter();
		const sources: ReceiptSource[] = [
			source,
			{ ...source, id: "2026-01-02_loja_002" },
		];
		const outcomes = await runAll(adapter, sources, "raw", runConfig, 2, {
			prepareFn: fakePrepareFn(imageInput),
		});
		expect(outcomes.map((o) => [o.receiptId, o.repeat])).toEqual([
			["2026-01-01_loja_001", 0],
			["2026-01-01_loja_001", 1],
			["2026-01-02_loja_002", 0],
			["2026-01-02_loja_002", 1],
		]);
	});
});

describe("writeArtifact / readArtifacts", () => {
	it("round-trips every written artifact for a run, keyed by receipt and repeat", () => {
		writeArtifact(dir, "run-1", {
			receiptId: "r-1",
			repeat: 0,
			status: "extracted",
			result: { raw: {}, receipt: null, latencyMs: 5 },
		});
		writeArtifact(dir, "run-1", {
			receiptId: "r-2",
			repeat: 0,
			status: "skipped",
			reason: "no image",
		});

		const artifacts = readArtifacts(dir, "run-1");
		expect(artifacts).toHaveLength(2);
		expect(artifacts.map((a) => a.receiptId).sort()).toEqual(["r-1", "r-2"]);
	});

	it("ignores manifest.json when reading artifacts back", () => {
		writeArtifact(dir, "run-1", {
			receiptId: "r-1",
			repeat: 0,
			status: "extracted",
			result: { raw: {}, receipt: null, latencyMs: 5 },
		});
		mkdirSync(join(dir, "run-1"), { recursive: true });
		writeFileSync(join(dir, "run-1", "manifest.json"), "{}");

		expect(readArtifacts(dir, "run-1")).toHaveLength(1);
	});
});
