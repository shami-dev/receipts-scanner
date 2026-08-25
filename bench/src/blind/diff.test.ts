import { describe, expect, it } from "vitest";
import type { CanonicalReceipt } from "../schema";
import { simpleReceipt } from "../score/fixtures";
import { diffReceipt } from "./diff";

function withLineName(
	receipt: CanonicalReceipt,
	index: number,
	rawName: string,
): CanonicalReceipt {
	const items = receipt.items.map((item, i) =>
		i === index ? { ...item, rawName } : item,
	);
	return { ...receipt, items };
}

describe("diffReceipt", () => {
	it("counts a pass that matches gold everywhere as full agreement, with no rows", () => {
		const gold = simpleReceipt();
		const diff = diffReceipt("r1", gold, [{ pass: "claude", receipt: gold }]);

		expect(diff.rows).toEqual([]);
		expect(diff.tallies.claude?.rawName).toEqual({ compared: 3, agreed: 3 });
		expect(diff.tallies.claude?.storeName).toEqual({ compared: 1, agreed: 1 });
	});

	it("raises one row per disagreeing field and still counts it as compared", () => {
		const gold = simpleReceipt();
		const blind = withLineName(gold, 1, "PRODUTO BETTA");
		const diff = diffReceipt("r1", gold, [{ pass: "openai", receipt: blind }]);

		const rows = diff.rows.filter((row) => row.field === "rawName");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.gold).toBe("PRODUTO BETA");
		expect(rows[0]?.readings).toEqual([
			{ pass: "openai", value: "PRODUTO BETTA", agrees: false },
		]);
		expect(diff.tallies.openai?.rawName).toEqual({ compared: 3, agreed: 2 });
	});

	it("puts both passes on one row, so a locus is adjudicated once", () => {
		const gold = simpleReceipt();
		const diff = diffReceipt("r1", gold, [
			{ pass: "claude", receipt: gold },
			{ pass: "openai", receipt: withLineName(gold, 0, "PRODUCTO ALFA X") },
		]);

		const rows = diff.rows.filter((row) => row.field === "rawName");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.readings.map((r) => [r.pass, r.agrees])).toEqual([
			["claude", true],
			["openai", false],
		]);
	});

	it("shows an agreeing pass's own reading, not an echo of the gold string", () => {
		const gold = simpleReceipt();
		// Differs from gold only by case/accent, which the scorer treats as a match.
		const claude = withLineName(gold, 0, "produto alfa");
		const diff = diffReceipt("r1", gold, [
			{ pass: "claude", receipt: claude },
			{ pass: "openai", receipt: withLineName(gold, 0, "PRODUTO OMEGA") },
		]);

		const row = diff.rows.find((r) => r.field === "rawName");
		const claudeReading = row?.readings.find((r) => r.pass === "claude");
		expect(claudeReading).toEqual({
			pass: "claude",
			value: "produto alfa",
			agrees: true,
		});
	});

	it("records a gold line no pass matched as a linePresence row", () => {
		const gold = simpleReceipt();
		const blind: CanonicalReceipt = {
			...gold,
			items: gold.items.slice(0, 2),
		};
		const diff = diffReceipt("r1", gold, [{ pass: "claude", receipt: blind }]);

		const presence = diff.rows.filter((row) => row.field === "linePresence");
		expect(presence).toHaveLength(1);
		expect(presence[0]?.readings).toEqual([
			{ pass: "claude", value: null, agrees: false },
		]);
		expect(diff.tallies.claude?.linePresence).toEqual({
			compared: 3,
			agreed: 2,
		});
	});

	it("records a line only a blind pass read — a candidate gold omission", () => {
		const gold = simpleReceipt();
		const extra = gold.items[0];
		if (!extra) throw new Error("fixture has no lines");
		const blind: CanonicalReceipt = {
			...gold,
			items: [...gold.items, { ...extra, rawName: "PRODUTO DELTA" }],
		};
		const diff = diffReceipt("r1", gold, [{ pass: "openai", receipt: blind }]);

		const extras = diff.rows.filter((row) => row.locus.kind === "extra-line");
		expect(extras).toHaveLength(1);
		expect(extras[0]?.gold).toBeNull();
		expect(extras[0]?.readings[0]?.value).toBe("PRODUTO DELTA");
	});

	it("excludes a hard-failed pass rather than counting it as disagreeing", () => {
		const gold = simpleReceipt();
		const diff = diffReceipt("r1", gold, [
			{ pass: "claude", receipt: null },
			{ pass: "openai", receipt: gold },
		]);

		expect(diff.failedPasses).toEqual(["claude"]);
		expect(diff.tallies.claude).toBeUndefined();
		expect(diff.tallies.openai?.rawName).toEqual({ compared: 3, agreed: 3 });
		expect(diff.rows).toEqual([]);
	});

	it("scores only oracle-free fields — a wrong price raises nothing", () => {
		const gold = simpleReceipt();
		const first = gold.items[0];
		if (!first) throw new Error("fixture has no lines");
		const blind: CanonicalReceipt = {
			...gold,
			items: [
				{
					...first,
					grossPriceCents: first.grossPriceCents + 500,
					totalPriceCents: first.totalPriceCents + 500,
				},
				...gold.items.slice(1),
			],
		};
		const diff = diffReceipt("r1", gold, [{ pass: "claude", receipt: blind }]);

		expect(diff.rows).toEqual([]);
		expect(diff.tallies.claude?.netTotalCents).toBeUndefined();
	});

	it("raises a receipt-level row for a misread store name", () => {
		const gold = simpleReceipt();
		const blind: CanonicalReceipt = {
			...gold,
			store: { ...gold.store, name: "Loja Sintetika" },
		};
		const diff = diffReceipt("r1", gold, [{ pass: "openai", receipt: blind }]);

		const row = diff.rows.find((r) => r.field === "storeName");
		expect(row?.locus.kind).toBe("receipt");
		expect(row?.readings[0]?.value).toBe("Loja Sintetika");
	});
});
