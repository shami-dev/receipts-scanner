import { describe, expect, it } from "vitest";
import {
	buildSubcategoryBreakdown,
	type SubcategorySpendInput,
} from "./subcategory-breakdown";

function input(
	over: Partial<SubcategorySpendInput> = {},
): SubcategorySpendInput {
	return {
		categoryId: "DAIRY",
		categoryName: "Dairy & Refrigerated",
		subcategoryId: "sub-cheese",
		subcategoryName: "Cheese",
		totalCents: 1_000,
		...over,
	};
}

describe("buildSubcategoryBreakdown", () => {
	it("ranks rows by spend and breaks ties by name", () => {
		const { rows } = buildSubcategoryBreakdown(
			[
				input({
					subcategoryId: "b",
					subcategoryName: "Yoghurt",
					totalCents: 500,
				}),
				input({
					subcategoryId: "a",
					subcategoryName: "Butter",
					totalCents: 500,
				}),
				input({
					subcategoryId: "c",
					subcategoryName: "Cheese",
					totalCents: 900,
				}),
			],
			10_000,
		);

		expect(rows.map((row) => row.name)).toEqual([
			"Cheese",
			"Butter",
			"Yoghurt",
		]);
	});

	it("takes shares against the period total, not against the rows", () => {
		// 3 000 of categorised spend inside a 10 000 period: the rows come to
		// 30%, and the missing 70% is the uncategorised column, not a rounding gap.
		const { rows } = buildSubcategoryBreakdown(
			[
				input({ subcategoryId: "a", totalCents: 2_000 }),
				input({ subcategoryId: "b", totalCents: 1_000 }),
			],
			10_000,
		);

		expect(rows.map((row) => row.sharePercent)).toEqual([20, 10]);
	});

	it("reports no share rather than dividing by a zero total", () => {
		const { rows } = buildSubcategoryBreakdown([input()], 0);
		expect(rows[0].sharePercent).toBe(0);
	});

	it("drops rows with no spend", () => {
		const { rows, hasData } = buildSubcategoryBreakdown(
			[input({ totalCents: 0 })],
			10_000,
		);
		expect(rows).toEqual([]);
		expect(hasData).toBe(false);
	});

	it("labels a known category from the taxonomy and keeps its glyph id", () => {
		const { rows } = buildSubcategoryBreakdown([input()], 10_000);
		expect(rows[0].categoryLabel).toBe("Dairy & Refrigerated");
		expect(rows[0].glyphCategoryId).toBe("DAIRY");
	});

	it("falls back to the stored name, and to no glyph, off the vocabulary", () => {
		const { rows, categories } = buildSubcategoryBreakdown(
			[
				input({
					categoryId: "HOUSEHOLD",
					categoryName: "Household",
					subcategoryName: "Cleaning",
				}),
			],
			10_000,
		);

		expect(rows[0].categoryLabel).toBe("Household");
		expect(rows[0].glyphCategoryId).toBeNull();
		expect(categories).toEqual([{ id: "HOUSEHOLD", label: "Household" }]);
	});

	it("lists each present category once, ranked by its own spend", () => {
		const { categories } = buildSubcategoryBreakdown(
			[
				input({ categoryId: "DAIRY", subcategoryId: "a", totalCents: 300 }),
				input({ categoryId: "DAIRY", subcategoryId: "b", totalCents: 300 }),
				input({
					categoryId: "MEAT_SEAFOOD",
					categoryName: "Meat & Seafood",
					subcategoryId: "c",
					totalCents: 500,
				}),
			],
			10_000,
		);

		// Dairy's two rows outweigh Meat's one, which a per-row order would miss.
		expect(categories).toEqual([
			{ id: "DAIRY", label: "Dairy & Refrigerated" },
			{ id: "MEAT_SEAFOOD", label: "Meat & Seafood" },
		]);
	});
});
