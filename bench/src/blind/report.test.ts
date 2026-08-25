import { describe, expect, it } from "vitest";
import { simpleReceipt } from "../score/fixtures";
import { collectForbiddenStrings, findCorpusLeaks } from "../score/report";
import { computeAnchoring } from "./anchoring";
import { diffReceipt } from "./diff";
import { renderAnchoringReport } from "./report";
import { buildWorksheet } from "./worksheet";

const META = {
	claudePasses: ["claude"],
	referencePass: "openai",
	models: { claude: "claude-test-20260101", openai: "gpt-test-2026-01-01" },
	runIds: { claude: "run-a", openai: "run-b" },
	promptFile: "prompts/extract.v1.md",
	promptHash: "abc123",
	prep: "raw",
	split: "dev",
	excluded: [{ count: 1, reason: "input type no blind pass accepts" }],
	generatedAt: "2026-08-24T00:00:00.000Z",
};

function anchoringFixture(verdict: "" | "gold-wrong" = "") {
	const gold = simpleReceipt();
	const first = gold.items[0];
	if (!first) throw new Error("fixture has no lines");
	const blind = {
		...gold,
		items: [{ ...first, rawName: "PRODUTO OMEGA" }, ...gold.items.slice(1)],
	};
	const diffs = [
		diffReceipt("r1", gold, [
			{ pass: "claude", receipt: gold },
			{ pass: "openai", receipt: blind },
		]),
	];
	const worksheet = buildWorksheet(diffs, {
		claude: "run-a",
		openai: "run-b",
	});
	const adjudicated = {
		...worksheet,
		rows: worksheet.rows.map((row) => ({ ...row, verdict })),
	};
	return computeAnchoring(diffs, adjudicated, {
		claudePasses: ["claude"],
		reference: "openai",
	});
}

describe("renderAnchoringReport", () => {
	it("leaks no corpus string — no product name, store or receipt id", () => {
		const markdown = renderAnchoringReport(
			anchoringFixture("gold-wrong"),
			META,
		);
		const forbidden = collectForbiddenStrings([
			{ id: "r1", strata: [], truth: simpleReceipt() },
		]);

		expect(forbidden.length).toBeGreaterThan(0);
		expect(findCorpusLeaks(markdown, forbidden)).toEqual([]);
	});

	it("states the delta as an upper bound and the gold error rate as a floor", () => {
		const markdown = renderAnchoringReport(
			anchoringFixture("gold-wrong"),
			META,
		);

		expect(markdown).toContain("upper bound");
		expect(markdown).toContain("floor, not an estimate");
	});

	it("prints the handicap the cross-vendor table has to carry", () => {
		const markdown = renderAnchoringReport(
			anchoringFixture("gold-wrong"),
			META,
		);

		expect(markdown).toContain("| `claude` | 1 | 33.3% |");
		expect(markdown).toContain("| `openai` | 0 | 0.0% |");
	});

	it("records the excluded receipts rather than quietly shrinking the sample", () => {
		const markdown = renderAnchoringReport(anchoringFixture(), META);

		expect(markdown).toContain("Excluded from the sample");
		expect(markdown).toContain("1 receipt(s)");
	});

	it("shows unadjudicated rows as outstanding instead of counting them as agreement", () => {
		const markdown = renderAnchoringReport(anchoringFixture(), META);

		expect(markdown).toContain("| not yet adjudicated | 1 |");
		expect(markdown).toContain("| gold wrong, blind right | 0 |");
	});

	it("names the gate rule as a band on the table, not a block", () => {
		const markdown = renderAnchoringReport(
			anchoringFixture("gold-wrong"),
			META,
		);

		expect(markdown).toContain("not blocked by this number");
		expect(markdown).toContain("uncertainty band");
	});
});
