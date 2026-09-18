import { describe, expect, it } from "vitest";
import { CATEGORY_COLOR_VAR, UNCATEGORISED } from "./category-visuals";
import { CATEGORY_IDS } from "./receipt-taxonomy";

describe("category visuals", () => {
	it("gives every category in the taxonomy a colour token", () => {
		expect(Object.keys(CATEGORY_COLOR_VAR).sort()).toEqual(
			[...CATEGORY_IDS].sort(),
		);
	});

	it("assigns each category its own token", () => {
		const tokens = Object.values(CATEGORY_COLOR_VAR);
		expect(new Set(tokens).size).toBe(tokens.length);
	});

	// The uncategorised remainder is not a category, and must not be able to
	// borrow a category's hue by accident.
	it("keeps the uncategorised grey out of the category palette", () => {
		expect(Object.values(CATEGORY_COLOR_VAR)).not.toContain(
			UNCATEGORISED.colorVar,
		);
		expect(CATEGORY_IDS).not.toContain(
			UNCATEGORISED.id as (typeof CATEGORY_IDS)[number],
		);
	});
});
