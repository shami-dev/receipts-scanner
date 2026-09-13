import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	CATEGORY_DISPLAY_NAMES,
	SUBCATEGORIES_BY_CATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import {
	CANONICAL_SUBCATEGORY_KEYS,
	CATEGORY_EMOJI,
	openmojiUrl,
	SUBCATEGORIES_WITHOUT_EMOJI,
	SUBCATEGORY_EMOJI,
	subcategoryEmojiCode,
} from "~/lib/subcategory-emoji";

const PUBLIC_DIR = join(process.cwd(), "public");
const allCodes = [
	...Object.values(CATEGORY_EMOJI),
	...Object.values(SUBCATEGORY_EMOJI),
];

describe("the subcategory glyph map", () => {
	it("covers every canonical subcategory except the ones opted out", () => {
		for (const key of CANONICAL_SUBCATEGORY_KEYS) {
			if (SUBCATEGORIES_WITHOUT_EMOJI.has(key)) {
				expect(SUBCATEGORY_EMOJI[key]).toBeUndefined();
			} else {
				expect(SUBCATEGORY_EMOJI[key], key).toBeTruthy();
			}
		}
	});

	it("has no key that is not a canonical subcategory", () => {
		const canonical = new Set(CANONICAL_SUBCATEGORY_KEYS);
		for (const key of Object.keys(SUBCATEGORY_EMOJI)) {
			expect(canonical.has(key), key).toBe(true);
		}
	});

	it("keys are already in canonical (subcategoryKey) form", () => {
		for (const key of Object.keys(SUBCATEGORY_EMOJI)) {
			expect(subcategoryKey(key)).toBe(key);
		}
	});

	it("has a fallback glyph for every category", () => {
		for (const id of Object.keys(CATEGORY_DISPLAY_NAMES)) {
			expect(CATEGORY_EMOJI[id as keyof typeof CATEGORY_EMOJI]).toBeTruthy();
		}
	});

	it("every referenced OpenMoji SVG is vendored", () => {
		for (const code of new Set(allCodes)) {
			const path = join(PUBLIC_DIR, "openmoji", `${code}.svg`);
			expect(existsSync(path), `${code}.svg`).toBe(true);
		}
	});

	it("vendors no OpenMoji SVG the map no longer references", () => {
		const referenced = new Set(allCodes);
		for (const file of readdirSync(join(PUBLIC_DIR, "openmoji"))) {
			if (!file.endsWith(".svg")) continue;
			expect(referenced.has(file.slice(0, -4)), file).toBe(true);
		}
	});
});

describe("subcategoryEmojiCode", () => {
	it("prefers the subcategory glyph", () => {
		expect(subcategoryEmojiCode("Cheese", "DAIRY")).toBe(
			SUBCATEGORY_EMOJI.cheese,
		);
	});

	it("resolves a re-cased / re-spaced name", () => {
		expect(
			subcategoryEmojiCode("FROZEN  DESSERTS & ICE  CREAM", "FROZEN"),
		).toBe(SUBCATEGORY_EMOJI["frozen-desserts-ice-cream"]);
	});

	it("falls back to the category glyph for an off-vocabulary name", () => {
		expect(subcategoryEmojiCode("Artisan Kimchi", "PANTRY")).toBe(
			CATEGORY_EMOJI.PANTRY,
		);
	});

	it("does not lend one category's glyph to another via a key collision", () => {
		// "Water & Hydration" is canonical under BEVERAGES only; on a DAIRY line
		// it is a proposal, so it must not resolve to the BEVERAGES water glyph.
		expect(subcategoryEmojiCode("Water & Hydration", "DAIRY")).toBe(
			CATEGORY_EMOJI.DAIRY,
		);
		expect(subcategoryEmojiCode("Water & Hydration", "BEVERAGES")).toBe(
			SUBCATEGORY_EMOJI["water-hydration"],
		);
	});

	it("uses the raw map when no category is given", () => {
		expect(subcategoryEmojiCode("Water & Hydration")).toBe(
			SUBCATEGORY_EMOJI["water-hydration"],
		);
	});

	it("falls back to the category glyph for the opted-out Uncategorized", () => {
		expect(subcategoryEmojiCode("Uncategorized", "DAIRY")).toBe(
			CATEGORY_EMOJI.DAIRY,
		);
	});

	it("returns null when nothing resolves", () => {
		expect(subcategoryEmojiCode(null)).toBeNull();
		expect(subcategoryEmojiCode("Whatever")).toBeNull();
		expect(subcategoryEmojiCode(undefined, null)).toBeNull();
	});
});

describe("openmojiUrl", () => {
	it("points at the vendored public path", () => {
		expect(openmojiUrl("1F9C0")).toBe("/openmoji/1F9C0.svg");
	});
});

describe("SUBCATEGORIES_BY_CATEGORY sanity", () => {
	it("still lists Uncategorized (the opted-out key)", () => {
		expect(
			Object.values(SUBCATEGORIES_BY_CATEGORY)
				.flat()
				.some((n) => subcategoryKey(n) === "uncategorized"),
		).toBe(true);
	});
});
