import { describe, expect, it } from "vitest";
import type { CanonicalLine } from "../schema";
import { alignLines } from "./assign";
import { duplicateLinesReceipt, simpleReceipt } from "./fixtures";
import { dropLine, splitLine, swapLines } from "./mutate";

const CONVENTION = "gross-and-discount" as const;

function names(lines: CanonicalLine[], indices: number[]): string[] {
	return indices.map((i) => (lines[i] as CanonicalLine).rawName);
}

describe("alignLines", () => {
	it("pairs an identical list one-to-one, in order", () => {
		const { items } = simpleReceipt();
		const alignment = alignLines(items, items, CONVENTION);
		expect(
			alignment.matched.map((m) => [m.goldIndex, m.predictedIndex]),
		).toEqual([
			[0, 0],
			[1, 1],
			[2, 2],
		]);
		expect(alignment.droppedGold).toEqual([]);
		expect(alignment.extraPredicted).toEqual([]);
	});

	it("is order-free: a reordered prediction still pairs by content", () => {
		const gold = simpleReceipt().items;
		const predicted = swapLines(simpleReceipt(), 0, 2).items;
		const alignment = alignLines(gold, predicted, CONVENTION);
		expect(alignment.droppedGold).toEqual([]);
		for (const pair of alignment.matched) {
			expect((predicted[pair.predictedIndex] as CanonicalLine).rawName).toBe(
				(gold[pair.goldIndex] as CanonicalLine).rawName,
			);
		}
	});

	it("separates indistinct duplicate names by price, which greedy matching cannot", () => {
		const gold = duplicateLinesReceipt().items;
		// Same two indistinct lines, emitted in the opposite order.
		const predicted = swapLines(duplicateLinesReceipt(), 0, 1).items;
		const alignment = alignLines(gold, predicted, CONVENTION);

		expect(alignment.droppedGold).toEqual([]);
		expect(alignment.extraPredicted).toEqual([]);
		for (const pair of alignment.matched) {
			expect(
				(predicted[pair.predictedIndex] as CanonicalLine).totalPriceCents,
			).toBe((gold[pair.goldIndex] as CanonicalLine).totalPriceCents);
		}
	});

	it("reports an omitted line as dropped, not as a mismatch", () => {
		const gold = simpleReceipt().items;
		const predicted = dropLine(simpleReceipt(), 1).items;
		const alignment = alignLines(gold, predicted, CONVENTION);
		expect(alignment.droppedGold).toEqual([1]);
		expect(alignment.extraPredicted).toEqual([]);
		expect(
			names(
				gold,
				alignment.matched.map((m) => m.goldIndex),
			),
		).toEqual(["PRODUTO ALFA", "PRODUTO GAMA"]);
	});

	it("reports the second half of a split line as an extra prediction", () => {
		const gold = simpleReceipt().items;
		const predicted = splitLine(simpleReceipt(), 0).items;
		const alignment = alignLines(gold, predicted, CONVENTION);
		expect(alignment.droppedGold).toEqual([]);
		expect(alignment.extraPredicted).toHaveLength(1);
		expect(alignment.matched).toHaveLength(3);
	});

	it("refuses a pairing below the similarity threshold, counting a drop and a hallucination", () => {
		const gold = simpleReceipt().items;
		const predicted = [
			{
				...(gold[0] as CanonicalLine),
				rawName: "XXXXXXXXXXXX",
				grossPriceCents: 9999,
				totalPriceCents: 9999,
				unitPriceCents: 9999,
			},
		];
		const alignment = alignLines(gold, predicted, CONVENTION);
		expect(alignment.matched).toEqual([]);
		expect(alignment.droppedGold).toEqual([0, 1, 2]);
		expect(alignment.extraPredicted).toEqual([0]);
	});

	it("handles an empty prediction as an all-dropped receipt", () => {
		const gold = simpleReceipt().items;
		const alignment = alignLines(gold, [], CONVENTION);
		expect(alignment.matched).toEqual([]);
		expect(alignment.droppedGold).toEqual([0, 1, 2]);
	});

	it("maximises total similarity rather than taking the first good-enough pair", () => {
		// Both predictions look like gold line 0 by name; only the assignment
		// that also honours the prices is optimal overall.
		const gold = duplicateLinesReceipt().items;
		const predicted = [
			{ ...(gold[1] as CanonicalLine) },
			{ ...(gold[0] as CanonicalLine) },
			{ ...(gold[2] as CanonicalLine) },
		];
		const alignment = alignLines(gold, predicted, CONVENTION);
		const pairs = alignment.matched.map((m) => [m.goldIndex, m.predictedIndex]);
		expect(pairs).toEqual([
			[0, 1],
			[1, 0],
			[2, 2],
		]);
	});
});
