import { describe, expect, it } from "vitest";
import type { InputClass } from "./input-class";
import {
	parseRoutingTable,
	ROUTING_TABLE_VERSION,
	type RoutingTable,
} from "./routing";
import { deriveClass } from "./routing-derive";
import { renderRoutingReport } from "./routing-report";
import { findCorpusLeaks } from "./score";
import { goldEntry, simpleReceipt } from "./score/fixtures";
import { scoreReceipt } from "./score/receipt";

const options = { discountConvention: "gross-and-discount" as const };

function scoreWith(receiptId: string, dropped: number, costUsd?: number) {
	const gold = goldEntry(receiptId, simpleReceipt());
	const predicted = {
		...gold.truth,
		items: gold.truth.items.slice(0, gold.truth.items.length - dropped),
	};
	return scoreReceipt(gold, { receipt: predicted, costUsd }, options);
}

const fallback = { adapter: "vision-a", model: "m1", prep: "raw" as const };

const table: RoutingTable = parseRoutingTable({
	version: ROUTING_TABLE_VERSION,
	derivedFrom: {
		split: "dev",
		primaryMetric: "lineF1",
		runIds: ["run-one"],
		corpusHash: "corpus-abc",
		generatedAt: "2026-08-25T00:00:00.000Z",
	},
	objectives: {
		accuracy: {
			routes: { "large-photo": fallback },
			fallback,
		},
		"accuracy-per-euro": { routes: {}, fallback },
	},
});

const pipelines = {
	"vision-a": "the receipt image itself to a vision model",
	"ocr-then-text":
		"local OCR reads the image; the named model only structures the text",
};

function reportFor(derivations: ReturnType<typeof deriveClass>[]) {
	return renderRoutingReport({
		table,
		pipelines,
		derivations,
		census: [
			{
				inputClass: "large-photo" as InputClass,
				dev: 2,
				test: 4,
				strata: [
					{ stratum: "photo", count: 6 },
					{ stratum: "thermal", count: 6 },
					{ stratum: "short", count: 3 },
					{ stratum: "medium", count: 2 },
					{ stratum: "long", count: 1 },
					{ stratum: "faded", count: 1 },
					{ stratum: "creased", count: 1 },
				],
			},
		],
		classRules: {
			"pdf-text-layer": "a PDF with text",
			"pdf-no-text-layer": "a PDF without text",
			"tall-narrow-render": "a tall narrow image",
			"large-photo": "a big photo",
			"small-image": "anything else",
		},
		generatedAt: "2026-08-25T01:00:00.000Z",
		gitSha: "deadbeef",
		notes: ["a caveat worth stating"],
	});
}

const twoCandidates = deriveClass(
	"large-photo",
	["r1", "r2"],
	[
		{
			runId: "run-one",
			target: fallback,
			repeats: [[scoreWith("r1", 0, 0.05), scoreWith("r2", 0, 0.05)]],
		},
		{
			runId: "run-two",
			target: { adapter: "ocr-then-text", model: "m2", prep: "raw" },
			repeats: [[scoreWith("r1", 1, 0.001), scoreWith("r2", 1, 0.001)]],
		},
	],
);

describe("renderRoutingReport", () => {
	it("spells out what each config's pipeline actually is", () => {
		const markdown = reportFor([twoCandidates]);
		expect(markdown).toContain("## Configs in this comparison");
		expect(markdown).toContain(
			"local OCR reads the image; the named model only structures the text",
		);
	});

	it("marks the accuracy and value winners in the candidate table", () => {
		const markdown = reportFor([twoCandidates]);
		// The roster names the config too, so pick the candidate row — the one
		// carrying its class coverage.
		const row = markdown
			.split("\n")
			.find(
				(line) =>
					line.includes("`ocr-then-text:m2:raw`") && line.includes("2/2"),
			);
		expect(row).toContain("**value**");
		expect(markdown).toMatch(/`vision-a:m1:raw`.*\*\*accuracy\*\*/);
	});

	it("states the cost gap in cents and in a month of receipts", () => {
		const markdown = reportFor([twoCandidates]);
		expect(markdown).toContain("The two objectives disagree here.");
		expect(markdown).toMatch(/4\.90c a receipt — \$4\.90 a month/);
	});

	it("reports the paired margin against the runner-up", () => {
		const markdown = reportFor([twoCandidates]);
		expect(markdown).toMatch(/Winner against runner-up `ocr-then-text:m2:raw`/);
		expect(markdown).toMatch(/95% CI \[.*\] pt, n=2/);
	});

	it("renders a class no run touched without inventing a winner", () => {
		const markdown = reportFor([deriveClass("small-image", [], [])]);
		expect(markdown).toContain("No dev run produced a score for this class.");
		expect(markdown).toContain("_fallback_");
	});

	it("truncates the stratum list rather than printing the corpus's whole catalogue", () => {
		const markdown = reportFor([twoCandidates]);
		expect(markdown).toContain("+2 more");
		expect(markdown).not.toContain("`creased`");
	});

	it("prints the table's provenance so a routed run can be traced back to it", () => {
		const markdown = reportFor([twoCandidates]);
		expect(markdown).toContain("- corpus: `corpus-abc`");
		expect(markdown).toContain("- `run-one`");
		expect(markdown).toContain("git: `deadbeef`");
	});

	it("leaks no corpus string — the same guard writeReport applies", () => {
		const markdown = reportFor([twoCandidates]);
		// A real gold `rawName` and a real store name, neither of which any
		// aggregate in this report has a route to.
		expect(
			findCorpusLeaks(markdown, ["PRODUTO ALFA", "Loja Sintetica"]),
		).toEqual([]);
	});
});
