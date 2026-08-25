import { describe, expect, it } from "vitest";
import { simpleReceipt } from "../score/fixtures";
import { diffReceipt } from "./diff";
import { buildWorksheet, renderWorksheet, rowId } from "./worksheet";

function diffsWithOneDisagreement() {
	const gold = simpleReceipt();
	const first = gold.items[0];
	if (!first) throw new Error("fixture has no lines");
	const blind = {
		...gold,
		items: [{ ...first, rawName: "PRODUTO OMEGA" }, ...gold.items.slice(1)],
	};
	return [
		diffReceipt("r1", gold, [
			{ pass: "claude", receipt: gold },
			{ pass: "openai", receipt: blind },
		]),
	];
}

describe("buildWorksheet", () => {
	it("starts every row unadjudicated", () => {
		const worksheet = buildWorksheet(diffsWithOneDisagreement(), {
			claude: "run-a",
			openai: "run-b",
		});

		expect(worksheet.rows).toHaveLength(1);
		expect(worksheet.rows[0]?.verdict).toBe("");
		expect(worksheet.runs).toEqual({ claude: "run-a", openai: "run-b" });
	});

	it("carries verdicts and notes forward when regenerated", () => {
		const runs = { claude: "run-a", openai: "run-b" };
		const first = buildWorksheet(diffsWithOneDisagreement(), runs);
		const adjudicated = {
			...first,
			rows: first.rows.map((row) => ({
				...row,
				verdict: "gold-wrong" as const,
				note: "receipt clearly prints OMEGA",
			})),
		};

		const regenerated = buildWorksheet(
			diffsWithOneDisagreement(),
			runs,
			{},
			adjudicated,
		);

		expect(regenerated.rows[0]?.verdict).toBe("gold-wrong");
		expect(regenerated.rows[0]?.note).toBe("receipt clearly prints OMEGA");
	});

	it("does not carry a verdict onto a different locus", () => {
		const runs = { claude: "run-a", openai: "run-b" };
		const adjudicated = buildWorksheet(diffsWithOneDisagreement(), runs);
		const rows = adjudicated.rows.map((row) => ({
			...row,
			id: `${row.id}-stale`,
			verdict: "gold-wrong" as const,
		}));

		const regenerated = buildWorksheet(
			diffsWithOneDisagreement(),
			runs,
			{},
			{
				...adjudicated,
				rows,
			},
		);

		expect(regenerated.rows[0]?.verdict).toBe("");
	});
});

describe("rowId", () => {
	it("is stable across two diffs of the same inputs", () => {
		const [a] = diffsWithOneDisagreement();
		const [b] = diffsWithOneDisagreement();
		const rowA = a?.rows[0];
		const rowB = b?.rows[0];
		if (!rowA || !rowB) throw new Error("expected a disagreement row");

		expect(rowId(rowA)).toBe(rowId(rowB));
	});
});

describe("renderWorksheet", () => {
	it("names the image file to open for each receipt", () => {
		const worksheet = buildWorksheet(
			diffsWithOneDisagreement(),
			{ claude: "run-a", openai: "run-b" },
			{ r1: "2026-01-01_loja_001.HEIC" },
		);

		expect(renderWorksheet(worksheet)).toContain(
			"Image: `bench/corpus/2026-01-01_loja_001.HEIC`",
		);
	});

	it("renders one column per pass and marks the agreeing one", () => {
		const markdown = renderWorksheet(
			buildWorksheet(diffsWithOneDisagreement(), {
				claude: "run-a",
				openai: "run-b",
			}),
		);

		expect(markdown).toContain(
			"| where | field | gold | claude | openai | verdict |",
		);
		expect(markdown).toContain("✓");
		expect(markdown).toContain("_unset_");
	});

	it("escapes a pipe in a product name so the table survives it", () => {
		const gold = simpleReceipt();
		const first = gold.items[0];
		if (!first) throw new Error("fixture has no lines");
		const blind = {
			...gold,
			items: [{ ...first, rawName: "PIPE | NAME" }, ...gold.items.slice(1)],
		};
		const worksheet = buildWorksheet(
			[diffReceipt("r1", gold, [{ pass: "openai", receipt: blind }])],
			{ openai: "run-b" },
		);

		expect(renderWorksheet(worksheet)).toContain("PIPE \\| NAME");
	});
});
