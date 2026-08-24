import { describe, expect, it } from "vitest";
import {
	levenshtein,
	nameSimilarity,
	namesMatch,
	normalizeName,
} from "./normalize";

describe("normalizeName", () => {
	it("folds case, diacritics and separator punctuation", () => {
		expect(normalizeName("Pão de Açúcar")).toBe("PAO DE ACUCAR");
		expect(normalizeName("PRODUTO-ALFA / BETA")).toBe("PRODUTO ALFA BETA");
		expect(normalizeName("  PRODUTO   ALFA  ")).toBe("PRODUTO ALFA");
	});

	it("leaves non-Latin script alone", () => {
		expect(normalizeName("蔬菜")).toBe("蔬菜");
	});

	it("does not drop digits or units, which are part of the reading", () => {
		expect(normalizeName("PRODUTO ALFA 500G")).toBe("PRODUTO ALFA 500G");
	});
});

describe("namesMatch", () => {
	it("matches names that differ only in case and accents", () => {
		expect(namesMatch("Pão de Mistura", "PAO DE MISTURA")).toBe(true);
	});

	it("accepts render truncation in either direction", () => {
		expect(namesMatch("PRODUTO ALFA ORIGINAL", "PRODUTO ALFA ORIG")).toBe(true);
		expect(namesMatch("PRODUTO ALFA ORIG", "PRODUTO ALFA ORIGINAL")).toBe(true);
	});

	it("rejects a prefix too short to identify anything", () => {
		expect(namesMatch("PRODUTO ALFA", "PRO")).toBe(false);
	});

	it("rejects a prefix that is a small fraction of the full name", () => {
		expect(namesMatch("PRODUTO ALFA GRANDE 500G EXTRA", "PRODUT")).toBe(false);
	});

	it("treats a printed typo as a different name — gold preserves it verbatim", () => {
		expect(namesMatch("ARROZ MILLET", "ARROZ MILLKET")).toBe(false);
	});

	it("does not accept a suffix or an infix, only a prefix", () => {
		expect(namesMatch("PRODUTO ALFA ORIGINAL", "ALFA ORIGINAL")).toBe(false);
	});
});

describe("nameSimilarity", () => {
	it("ranks exact above tolerated truncation above fuzzy", () => {
		const exact = nameSimilarity("PRODUTO ALFA", "PRODUTO ALFA");
		const truncated = nameSimilarity(
			"PRODUTO ALFA ORIGINAL",
			"PRODUTO ALFA ORIG",
		);
		const fuzzy = nameSimilarity("PRODUTO ALFA", "PRODUTO ALFB");
		expect(exact).toBe(1);
		expect(truncated).toBeLessThan(exact);
		expect(fuzzy).toBeLessThan(truncated);
		expect(fuzzy).toBeGreaterThan(0);
	});

	it("bottoms out at zero for unrelated names", () => {
		expect(nameSimilarity("PRODUTO ALFA", "XXXXXXXXXXXX")).toBe(0);
	});
});

describe("levenshtein", () => {
	it("counts single-character edits", () => {
		expect(levenshtein("ALFA", "ALFA")).toBe(0);
		expect(levenshtein("ALFA", "ALFB")).toBe(1);
		expect(levenshtein("ALFA", "ALF")).toBe(1);
		expect(levenshtein("", "ALFA")).toBe(4);
	});
});
