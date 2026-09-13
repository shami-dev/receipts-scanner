import { describe, expect, it } from "vitest";
import { buildClassificationPrompt } from "./openai.server";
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
				!isValidCategoryId(id) ||
				canonicalizeSubcategory(id, name)?.canonical !== true,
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

	it("files non-food lines under OTHER / Not food", () => {
		expect(prompt).toContain(
			'Every line with "pantryRelevant": false (not food or drink, defined below) is OTHER / "Not food"',
		);
	});

	it("numbers one product per line and states the count", () => {
		expect(prompt).toContain("Products (2 total):\n1. LEITE\n2. VINHO");
	});
});
