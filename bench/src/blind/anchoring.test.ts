import { describe, expect, it } from "vitest";
import type { CanonicalReceipt } from "../schema";
import { simpleReceipt } from "../score/fixtures";
import { computeAnchoring, discordanceOn } from "./anchoring";
import { diffReceipt } from "./diff";
import {
	buildWorksheet,
	type Verdict,
	type Worksheet,
	type WorksheetRow,
} from "./worksheet";

function renamed(
	receipt: CanonicalReceipt,
	index: number,
	rawName: string,
): CanonicalReceipt {
	return {
		...receipt,
		items: receipt.items.map((item, i) =>
			i === index ? { ...item, rawName } : item,
		),
	};
}

const RUNS = { claude: "run-a", openai: "run-b" };
const FAMILY = { claudePasses: ["claude"], reference: "openai" } as const;

function adjudicate(worksheet: Worksheet, verdict: Verdict): Worksheet {
	return {
		...worksheet,
		rows: worksheet.rows.map((row: WorksheetRow) => ({ ...row, verdict })),
	};
}

describe("computeAnchoring", () => {
	it("reports each pass's agreement rate with gold", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: gold },
				{ pass: "openai", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
			]),
		];
		const anchoring = computeAnchoring(
			diffs,
			buildWorksheet(diffs, RUNS),
			FAMILY,
		);

		const claude = anchoring.passes.find((p) => p.pass === "claude");
		const openai = anchoring.passes.find((p) => p.pass === "openai");
		expect(claude?.headlineAgreementPoints).toBeCloseTo(100);
		expect(openai?.headlineAgreed).toBe(2);
		expect(openai?.headlineCompared).toBe(3);
		expect(openai?.headlineAgreementPoints).toBeCloseTo(66.7, 1);
	});

	it("reports the family delta as Claude minus the reference pass", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: gold },
				{ pass: "openai", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
			]),
		];
		const anchoring = computeAnchoring(
			diffs,
			buildWorksheet(diffs, RUNS),
			FAMILY,
		);

		expect(anchoring.familyDeltas).toHaveLength(1);
		expect(anchoring.familyDeltas[0]?.pass).toBe("claude");
		expect(anchoring.familyDeltas[0]?.deltaPoints).toBeCloseTo(33.3, 1);
	});

	it("charges a pass a handicap only for gold errors it reproduced", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: gold },
				{ pass: "openai", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
			]),
		];
		// The human ruled gold wrong: openai read it correctly, claude repeated
		// gold's error — that agreement is a free point for claude.
		const worksheet = adjudicate(buildWorksheet(diffs, RUNS), "gold-wrong");
		const anchoring = computeAnchoring(diffs, worksheet, FAMILY);

		const claude = anchoring.passes.find((p) => p.pass === "claude");
		const openai = anchoring.passes.find((p) => p.pass === "openai");
		expect(claude?.reproducedGoldErrors).toBe(1);
		expect(claude?.handicapPoints).toBeCloseTo(33.3, 1);
		expect(openai?.reproducedGoldErrors).toBe(0);
		expect(openai?.handicapPoints).toBe(0);
	});

	it("charges no handicap when the human ruled gold right", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: gold },
				{ pass: "openai", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
			]),
		];
		const anchoring = computeAnchoring(
			diffs,
			adjudicate(buildWorksheet(diffs, RUNS), "gold-right"),
			FAMILY,
		);

		expect(
			anchoring.passes.find((p) => p.pass === "claude")?.reproducedGoldErrors,
		).toBe(0);
		expect(anchoring.goldErrorFloorPoints).toBe(0);
	});

	it("counts unadjudicated rows rather than resolving them", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: gold },
				{ pass: "openai", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
			]),
		];
		const anchoring = computeAnchoring(
			diffs,
			buildWorksheet(diffs, RUNS),
			FAMILY,
		);

		expect(anchoring.headlineVerdicts.unadjudicated).toBe(1);
		expect(anchoring.headlineVerdicts["gold-wrong"]).toBe(0);
		expect(anchoring.goldErrorFloorPoints).toBe(0);
	});

	it("excludes linePresence from the overall field rate", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [{ pass: "claude", receipt: gold }]),
		];
		const anchoring = computeAnchoring(diffs, buildWorksheet(diffs, RUNS));

		const claude = anchoring.passes.find((p) => p.pass === "claude");
		// 3 lines x (rawName, unit) + 3 receipt fields = 9; linePresence's 3 are not counted.
		expect(claude?.overallCompared).toBe(9);
	});
});

describe("discordanceOn", () => {
	it("counts only the lines where exactly one pass agreed", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
				{ pass: "openai", receipt: renamed(gold, 1, "PRODUTO SIGMA") },
			]),
		];
		const worksheet = buildWorksheet(diffs, RUNS);
		const rows = worksheet.rows.filter((row) => row.field === "rawName");

		const discordance = discordanceOn(rows, "claude", "openai");
		expect(discordance.claudeOnlyAgrees).toBe(1);
		expect(discordance.referenceOnlyAgrees).toBe(1);
		expect(discordance.neitherAgrees).toBe(0);
		// b == c: no evidence either way, and the continuity correction makes z negative.
		expect(discordance.z).toBeLessThanOrEqual(0);
	});

	it("has no z when there are no discordant pairs", () => {
		expect(discordanceOn([], "claude", "openai").z).toBeNull();
	});
});

describe("computeAnchoring with two Claude passes", () => {
	it("gives each Claude pass its own delta against the one reference", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [
				{ pass: "claude-opus-5", receipt: gold },
				{ pass: "claude-opus-4-5", receipt: renamed(gold, 0, "PRODUTO OMEGA") },
				{ pass: "openai", receipt: renamed(gold, 1, "PRODUTO SIGMA") },
			]),
		];
		const anchoring = computeAnchoring(diffs, buildWorksheet(diffs, RUNS), {
			claudePasses: ["claude-opus-5", "claude-opus-4-5"],
			reference: "openai",
		});

		expect(anchoring.referencePass).toBe("openai");
		expect(anchoring.familyDeltas.map((d) => d.pass)).toEqual([
			"claude-opus-5",
			"claude-opus-4-5",
		]);
		// opus-5 agreed 3/3, openai 2/3 → +33.3; opus-4-5 agreed 2/3 → 0.
		expect(anchoring.familyDeltas[0]?.deltaPoints).toBeCloseTo(33.3, 1);
		expect(anchoring.familyDeltas[1]?.deltaPoints).toBeCloseTo(0, 1);
	});

	it("returns no deltas when no reference pass is named", () => {
		const gold = simpleReceipt();
		const diffs = [
			diffReceipt("r1", gold, [{ pass: "claude-opus-5", receipt: gold }]),
		];
		const anchoring = computeAnchoring(diffs, buildWorksheet(diffs, RUNS));

		expect(anchoring.familyDeltas).toEqual([]);
		expect(anchoring.referencePass).toBeNull();
	});
});
