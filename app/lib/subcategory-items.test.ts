import { describe, expect, it } from "vitest";
import {
	rankSubcategoryItems,
	type SubcategoryItem,
} from "./subcategory-items";

function item(over: Partial<SubcategoryItem> = {}): SubcategoryItem {
	return {
		id: "p1",
		name: "Gouda slices",
		totalCents: 1_000,
		purchaseCount: 1,
		...over,
	};
}

describe("rankSubcategoryItems", () => {
	it("ranks by spend, descending", () => {
		const items = rankSubcategoryItems([
			item({ id: "a", name: "Feta", totalCents: 300 }),
			item({ id: "b", name: "Parmesan", totalCents: 900 }),
		]);
		expect(items.map((row) => row.id)).toEqual(["b", "a"]);
	});

	it("breaks a spend tie by name", () => {
		const items = rankSubcategoryItems([
			item({ id: "a", name: "Mozzarella", totalCents: 500 }),
			item({ id: "b", name: "Feta", totalCents: 500 }),
		]);
		expect(items.map((row) => row.id)).toEqual(["b", "a"]);
	});

	it("drops a product with nothing spent", () => {
		const items = rankSubcategoryItems([
			item({ id: "a", totalCents: 0 }),
			item({ id: "b", totalCents: 250 }),
		]);
		expect(items.map((row) => row.id)).toEqual(["b"]);
	});

	it("does not mutate the input array", () => {
		const input = [
			item({ id: "a", totalCents: 100 }),
			item({ id: "b", totalCents: 900 }),
		];
		rankSubcategoryItems(input);
		expect(input.map((row) => row.id)).toEqual(["a", "b"]);
	});
});
