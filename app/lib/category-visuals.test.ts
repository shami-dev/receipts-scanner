import { describe, expect, it } from "vitest";
import {
	CATEGORY_COLOR_VAR,
	DONUT_RING_ORDER,
	UNCATEGORISED,
} from "./category-visuals";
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

	// A category missing from the ring order would silently drop out of the
	// donut; a duplicate would draw one twice and overstate the ring.
	it("seats every category on the ring exactly once", () => {
		expect([...DONUT_RING_ORDER].sort()).toEqual([...CATEGORY_IDS].sort());
	});

	// The order is the palette's adjacency guarantee — the pairs the colour
	// search separated are the pairs that end up touching. Taxonomy order would
	// seat the four warm hues (Dairy, Bakery, Grains, Pantry) in a row.
	it("does not fall back to taxonomy order", () => {
		expect(DONUT_RING_ORDER).not.toEqual([...CATEGORY_IDS]);
	});
});
