import { describe, expect, it } from "vitest";
import { toBlocks, toColumns } from "~/components/dashboard/card-columns";
import type { Card } from "~/lib/insights/types";

const card = (id: string, size: string) => ({ id, size, says: id }) as Card;

const CARDS = [
	card("trips", "square"),
	card("rivals", "square"),
	card("meat", "wide"),
	card("drinks", "tall"),
	card("eggs", "square"),
	card("price", "square"),
	card("plants", "strip"),
];

describe("toBlocks", () => {
	it("keeps cards that fill a row together", () => {
		expect(
			toBlocks(CARDS).map(({ cards }) => cards.map(({ id }) => id)),
		).toEqual([
			["trips", "rivals"],
			["meat"],
			["drinks", "eggs", "price"],
			["plants"],
		]);
	});
});

describe("toColumns", () => {
	const orders = (count: number) =>
		toColumns(toBlocks(CARDS), count).map((column) =>
			column.map(({ order }) => order),
		);

	it("keeps the order in one column", () => {
		expect(orders(1)).toEqual([[0, 1, 2, 3]]);
	});

	it("puts each block on the shortest column", () => {
		expect(orders(2)).toEqual([
			[0, 2],
			[1, 3],
		]);
	});

	it("never makes more columns than blocks", () => {
		expect(orders(9)).toHaveLength(4);
		expect(toColumns([], 3)).toEqual([[]]);
	});
});
