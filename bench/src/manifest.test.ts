import { describe, expect, it } from "vitest";
import type { CorpusEntry } from "./corpus";
import {
	buildRunId,
	buildUnlabelledRunId,
	corpusHash,
	currentGitSha,
	hashPrompt,
	unlabelledCorpusHash,
} from "./manifest";
import type { ReceiptSource } from "./runner";

describe("hashPrompt", () => {
	it("is deterministic for the same text", () => {
		expect(hashPrompt("read the receipt")).toBe(hashPrompt("read the receipt"));
	});

	it("changes when the prompt text changes by even one character", () => {
		expect(hashPrompt("read the receipt")).not.toBe(
			hashPrompt("read the receipt."),
		);
	});
});

function entry(id: string, totalPaidCents: number): CorpusEntry {
	return {
		file: `${id}.gold.json`,
		gold: {
			id,
			source: {
				file: `${id}.jpg`,
				capture: "photo",
				hasTextLayer: false,
				transcribedBy: "test",
			},
			strata: ["photo", "short"],
			truth: {
				store: { name: "LOJA", address: "RUA 1" },
				transactionDate: "2026-01-01T10:00:00",
				currency: "EUR",
				receiptKind: "grocery",
				pantryRelevant: true,
				totalPaidCents,
				items: [
					{
						rawName: "ITEM",
						quantity: 1,
						unit: "pieces",
						unitPriceCents: totalPaidCents,
						grossPriceCents: totalPaidCents,
						discountCents: 0,
						totalPriceCents: totalPaidCents,
						taxClass: "A",
						taxRatePercent: 23,
					},
				],
			},
			notes: "synthetic",
		},
	};
}

describe("corpusHash", () => {
	it("is deterministic and order-independent", () => {
		const a = [
			entry("2026-01-01_loja_001", 100),
			entry("2026-01-02_loja_002", 200),
		];
		const b = [
			entry("2026-01-02_loja_002", 200),
			entry("2026-01-01_loja_001", 100),
		];
		expect(corpusHash(a)).toBe(corpusHash(b));
	});

	it("changes when a single receipt's truth changes", () => {
		const a = [entry("2026-01-01_loja_001", 100)];
		const b = [entry("2026-01-01_loja_001", 101)];
		expect(corpusHash(a)).not.toBe(corpusHash(b));
	});
});

describe("currentGitSha", () => {
	it("returns the trimmed output of the injected git runner", () => {
		expect(currentGitSha(() => "abc123\n")).toBe("abc123");
	});

	it("returns null when the injected runner throws (no git, not a repo)", () => {
		expect(
			currentGitSha(() => {
				throw new Error("not a git repository");
			}),
		).toBeNull();
	});
});

describe("buildRunId", () => {
	it("embeds adapter, model, prep and split, and is filesystem-safe", () => {
		const runId = buildRunId(
			"openai-vision",
			"gpt-4o-2024-11-20",
			"raw",
			"dev",
			new Date("2026-03-04T17:45:00.123Z"),
		);
		expect(runId).toContain("openai-vision");
		expect(runId).toContain("gpt-4o-2024-11-20");
		expect(runId).toContain("raw");
		expect(runId).toContain("dev");
		expect(runId).not.toMatch(/[:]/);
	});

	it("leaves a single-call run's id exactly as it was before strategies existed", () => {
		const now = new Date("2026-03-04T17:45:00.123Z");
		expect(
			buildRunId("openai-vision", "gpt-4o", "raw", "dev", now, "single"),
		).toBe(buildRunId("openai-vision", "gpt-4o", "raw", "dev", now));
	});

	it("names the strategy in the id when there is one", () => {
		const runId = buildRunId(
			"openai-vision",
			"gpt-4o",
			"raw",
			"dev",
			new Date("2026-03-04T17:45:00.123Z"),
			"repair-k2",
		);
		expect(runId).toContain("__repair-k2__dev__");
	});

	it("leaves an id with no reasoningEffort or verbosity exactly as before this axis existed", () => {
		const now = new Date("2026-03-04T17:45:00.123Z");
		expect(
			buildRunId("openai-vision", "gpt-4o", "raw", "dev", now, "single"),
		).toBe(
			buildRunId(
				"openai-vision",
				"gpt-4o",
				"raw",
				"dev",
				now,
				"single",
				null,
				null,
			),
		);
	});

	it("names reasoningEffort and verbosity in the id when set", () => {
		const runId = buildRunId(
			"openai-vision",
			"gpt-5.6-luna",
			"raw",
			"dev",
			new Date("2026-03-04T17:45:00.123Z"),
			"single",
			"low",
			"medium",
		);
		expect(runId).toContain("__low__medium__dev__");
	});

	it("distinguishes three reasoning-effort levels of the same model/prep/split as three distinct ids", () => {
		const now = new Date("2026-03-04T17:45:00.123Z");
		const ids = (["none", "low", "medium"] as const).map((effort) =>
			buildRunId(
				"openai-vision",
				"gpt-5.6-luna",
				"raw",
				"dev",
				now,
				"single",
				effort,
				"low",
			),
		);
		expect(new Set(ids).size).toBe(3);
	});
});

describe("buildUnlabelledRunId", () => {
	it("embeds adapter, model and prep, and is tagged unlabelled", () => {
		const runId = buildUnlabelledRunId(
			"openai-vision",
			"gpt-4o-2024-11-20",
			"raw",
			new Date("2026-03-04T17:45:00.123Z"),
		);
		expect(runId).toContain("openai-vision");
		expect(runId).toContain("gpt-4o-2024-11-20");
		expect(runId).toContain("__unlabelled__");
		expect(runId).not.toMatch(/[:]/);
	});
});

function source(id: string, bytes: string): ReceiptSource {
	return {
		id,
		strata: [],
		file: `${id}.jpg`,
		bytes: new TextEncoder().encode(bytes),
	};
}

describe("unlabelledCorpusHash", () => {
	it("is deterministic and order-independent", () => {
		const a = [source("r1", "aaa"), source("r2", "bbb")];
		const b = [source("r2", "bbb"), source("r1", "aaa")];
		expect(unlabelledCorpusHash(a)).toBe(unlabelledCorpusHash(b));
	});

	it("changes when a receipt's bytes change without its id changing", () => {
		const a = [source("r1", "aaa")];
		const b = [source("r1", "aab")];
		expect(unlabelledCorpusHash(a)).not.toBe(unlabelledCorpusHash(b));
	});
});
