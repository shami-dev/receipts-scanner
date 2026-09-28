import { describe, expect, it } from "vitest";
import {
	buildClassificationPrompt,
	validateClassification,
} from "./openai.server";
import {
	CATEGORY_IDS,
	canonicalizeSubcategory,
	getSubcategoriesForCategory,
	isValidCategoryId,
} from "./receipt-taxonomy";

const prompt = buildClassificationPrompt("Test Store", ["LEITE", "VINHO"]);

/**
 * Every `CATEGORY / "Name"` pair the prompt's rules point at. This guards
 * validity only — a rule that names a bare category is invisible to it, and two
 * rules sending one product to two canonical pairs would both pass.
 */
function citations(text: string): { id: string; name: string }[] {
	return [...text.matchAll(/([A-Z_]+) \/ "([^"]+)"/g)].map((match) => ({
		id: match[1],
		name: match[2],
	}));
}

describe("buildClassificationPrompt", () => {
	it("cites only category/subcategory pairs the vocabulary holds", () => {
		const cited = citations(prompt);
		// A regex that silently matched nothing would pass the loop below.
		expect(cited.length).toBeGreaterThan(50);

		const broken = cited.filter(
			({ id, name }) =>
				!isValidCategoryId(id) || canonicalizeSubcategory(id, name) !== name,
		);
		expect(broken).toEqual([]);
	});

	it("renders every canonical name quoted on its category's vocabulary line", () => {
		for (const id of CATEGORY_IDS) {
			const line = prompt
				.split("\n")
				.find((candidate) => candidate.startsWith(`- ${id}: `));
			expect(line, id).toBeDefined();
			for (const name of getSubcategoriesForCategory(id)) {
				expect(line).toContain(`"${name}"`);
			}
		}
	});

	it("files non-food lines under OTHER / Not Food", () => {
		expect(prompt).toContain(
			'Every line with "pantryRelevant": false (not food or drink, defined below) is OTHER / "Not Food"',
		);
	});

	it("numbers one product per line and states the count", () => {
		expect(prompt).toContain("Products (2 total):\n1. LEITE\n2. VINHO");
	});
});

describe("validateClassification", () => {
	const item = (
		overrides: Partial<Parameters<typeof validateClassification>[0][number]>,
	) => ({
		category: "DAIRY" as const,
		subcategory: "Cheese",
		productType: "Cheddar",
		pantryRelevant: true,
		...overrides,
	});

	it("keeps a pair that is on the list, in the list's own spelling", () => {
		expect(
			validateClassification([item({ subcategory: "cheese" })], 1),
		).toEqual([item({ subcategory: "Cheese" })]);
	});

	it("drops a subcategory from another category's list to empty, for review to pick", () => {
		expect(
			validateClassification([item({ subcategory: "Fresh Fruit" })], 1),
		).toEqual([item({ subcategory: "" })]);
	});

	it("keeps an empty subcategory empty", () => {
		expect(validateClassification([item({ subcategory: "" })], 1)).toEqual([
			item({ subcategory: "" }),
		]);
	});

	it("files a non-food item under OTHER / Not Food whatever pair came with it", () => {
		expect(
			validateClassification([item({ pantryRelevant: false })], 1),
		).toEqual([
			item({
				category: "OTHER",
				subcategory: "Not Food",
				pantryRelevant: false,
			}),
		]);
	});

	it("marks an item filed under OTHER / Not Food as not food", () => {
		expect(
			validateClassification(
				[item({ category: "OTHER", subcategory: "Not Food" })],
				1,
			),
		).toEqual([
			item({
				category: "OTHER",
				subcategory: "Not Food",
				pantryRelevant: false,
			}),
		]);
	});

	it("throws when the count doesn't match the items sent", () => {
		expect(() => validateClassification([item({})], 2)).toThrow(
			/returned 1 items, expected 2/,
		);
	});
});
