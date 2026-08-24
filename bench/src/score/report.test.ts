import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate";
import { discountedReceipt, goldEntry, simpleReceipt } from "./fixtures";
import { dropLine } from "./mutate";
import { scoreReceipt } from "./receipt";
import {
	anonymizeReceiptId,
	assertNoCorpusLeak,
	collectForbiddenStrings,
	findCorpusLeaks,
	renderReport,
	writeReport,
} from "./report";

const GROSS = { discountConvention: "gross-and-discount" } as const;

const golds = [
	goldEntry("2026-03-04_loja-sintetica_001", discountedReceipt(), [
		"photo",
		"short",
		"has-discounts",
	]),
	goldEntry("2026-03-05_loja-sintetica_002", simpleReceipt(), [
		"photo",
		"long",
	]),
];

const scores = [
	scoreReceipt(
		golds[0],
		{ receipt: discountedReceipt(), costUsd: 0.02, latencyMs: 1500 },
		GROSS,
	),
	scoreReceipt(
		golds[1],
		{ receipt: dropLine(simpleReceipt(), 1), costUsd: 0.02, latencyMs: 2500 },
		GROSS,
	),
];

const summary = aggregate(scores);
const meta = {
	configId: "openai-vision:gpt-x-2026-01-01:extract.v1:raw",
	model: "gpt-x-2026-01-01",
	prompt: "sha256:abc123",
	prep: "raw",
	split: "dev" as const,
	repeat: 1,
	gitSha: "abcdef0",
	generatedAt: "2026-03-06T10:00:00Z",
};

describe("anonymizeReceiptId", () => {
	it("is stable, short and not the real id", () => {
		const hashed = anonymizeReceiptId("2026-03-04_loja-sintetica_001");
		expect(hashed).toMatch(/^r-[0-9a-f]{4}$/);
		expect(hashed).toBe(anonymizeReceiptId("2026-03-04_loja-sintetica_001"));
		expect(hashed).not.toBe(
			anonymizeReceiptId("2026-03-05_loja-sintetica_002"),
		);
	});
});

describe("renderReport", () => {
	const markdown = renderReport(scores, summary, meta);

	it("carries the headline, per-stratum and per-field tables", () => {
		expect(markdown).toContain("## Headline");
		expect(markdown).toContain("## Per stratum");
		expect(markdown).toContain("has-discounts");
		expect(markdown).toContain("droppedLineRate");
		expect(markdown).toContain("## Oracles vs ground truth");
	});

	it("identifies receipts only by their hash", () => {
		expect(markdown).toContain(anonymizeReceiptId(golds[0].id));
		expect(markdown).not.toContain(golds[0].id);
	});

	it("contains no item name, store name, address or capture date", () => {
		expect(findCorpusLeaks(markdown, collectForbiddenStrings(golds))).toEqual(
			[],
		);
	});

	it("flags a replay, which can silently mix model versions across days", () => {
		const replayed = renderReport(scores, summary, {
			...meta,
			replayOf: "run-42",
		});
		expect(replayed).toContain("replay of");
	});

	it("prints the test-split touch count so erosion is visible next to the number", () => {
		const onTest = renderReport(scores, summary, {
			...meta,
			split: "test",
			testTouchCount: 3,
		});
		expect(onTest).toContain("test-split touches by this config: **3**");
	});

	it("says which fields a config could not attempt, so it is not flattered", () => {
		const netOnlyScores = [
			scoreReceipt(
				golds[0],
				{ receipt: discountedReceipt() },
				{ discountConvention: "net-only" },
			),
		];
		const markdownNetOnly = renderReport(
			netOnlyScores,
			aggregate(netOnlyScores),
			meta,
		);
		expect(markdownNetOnly).toContain("Fields this config cannot express");
		expect(markdownNetOnly).toContain("not attempted");
	});
});

describe("the corpus leak guard", () => {
	const forbidden = collectForbiddenStrings(golds);

	it("collects item names, store name, address and the real ids", () => {
		expect(forbidden).toContain("PRODUTO ALFA GRANDE");
		expect(forbidden).toContain("Loja Sintetica");
		expect(forbidden).toContain("2026-03-04_loja-sintetica_001");
	});

	it("ignores fragments too short to identify anything", () => {
		expect(
			collectForbiddenStrings([goldEntry("id", simpleReceipt())]),
		).not.toContain("EUR");
	});

	it("catches a corpus string regardless of case", () => {
		expect(findCorpusLeaks("... produto alfa grande ...", forbidden)).toContain(
			"PRODUTO ALFA GRANDE",
		);
	});

	it("throws rather than describing what leaked, which would leak it again", () => {
		expect(() => assertNoCorpusLeak("PRODUTO ALFA GRANDE", forbidden)).toThrow(
			/must not be committed/,
		);
		expect(() =>
			assertNoCorpusLeak("PRODUTO ALFA GRANDE", forbidden),
		).not.toThrow(/PRODUTO/);
	});
});

describe("writeReport", () => {
	it("writes a clean report", () => {
		const path = join(mkdtempSync(join(tmpdir(), "bench-report-")), "out.md");
		writeReport(
			path,
			renderReport(scores, summary, meta),
			collectForbiddenStrings(golds),
		);
		expect(readFileSync(path, "utf-8")).toContain("## Headline");
	});

	it("refuses to leave a leaked file on disk", () => {
		const path = join(mkdtempSync(join(tmpdir(), "bench-report-")), "out.md");
		expect(() =>
			writeReport(
				path,
				"# leak\n\nPRODUTO ALFA GRANDE\n",
				collectForbiddenStrings(golds),
			),
		).toThrow();
		expect(() => readFileSync(path, "utf-8")).toThrow();
	});
});
