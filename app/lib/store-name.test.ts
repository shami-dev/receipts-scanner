import { describe, expect, it } from "vitest";
import {
	canonicalStoreName,
	displayStoreName,
	normalizeStoreName,
} from "~/lib/store-name";

describe("normalizeStoreName", () => {
	it("folds case", () => {
		expect(normalizeStoreName("MERCADONA")).toBe("mercadona");
		expect(normalizeStoreName("Mercadona")).toBe("mercadona");
	});

	it("folds accents, including on letters SQLite's lower() leaves alone", () => {
		expect(normalizeStoreName("MINIPREÇO")).toBe("minipreco");
		expect(normalizeStoreName("Minipreço")).toBe("minipreco");
		expect(normalizeStoreName("INTERMARCHÉ")).toBe("intermarche");
		expect(normalizeStoreName("Mercearia São Bento")).toBe(
			"mercearia sao bento",
		);
	});

	it("tidies surrounding and repeated whitespace", () => {
		expect(normalizeStoreName("  Pingo   Doce  ")).toBe("pingo doce");
	});

	it("leaves interior punctuation and branch suffixes in — that is chainOf's job", () => {
		expect(normalizeStoreName("PINGO DOCE - LOJA 0421")).toBe(
			"pingo doce - loja 0421",
		);
		expect(normalizeStoreName("Pingo Doce")).not.toBe(
			normalizeStoreName("Pingo Doce - Loja 0421"),
		);
	});

	it("strips leading and trailing OCR punctuation the model varies between scans", () => {
		expect(normalizeStoreName("Lidl.")).toBe("lidl");
		expect(normalizeStoreName("Mercadona,")).toBe("mercadona");
		expect(normalizeStoreName("* CONTINENTE *")).toBe("continente");
	});

	it("returns an empty string for a name with no letters or digits", () => {
		expect(normalizeStoreName("   ")).toBe("");
		expect(normalizeStoreName("--")).toBe("");
	});

	it("is idempotent", () => {
		for (const name of ["MINIPREÇO  Benfica", "Lidl.", "* Pão de Açúcar *"]) {
			const once = normalizeStoreName(name);
			expect(normalizeStoreName(once)).toBe(once);
		}
	});
});

describe("canonicalStoreName", () => {
	it("trims and uppercases", () => {
		expect(canonicalStoreName("  Pingo Doce  ")).toBe("PINGO DOCE");
	});

	it("uppercases accented letters", () => {
		expect(canonicalStoreName("minipreço")).toBe("MINIPREÇO");
		expect(canonicalStoreName("Mercearia São Bento")).toBe(
			"MERCEARIA SÃO BENTO",
		);
	});

	it("returns an empty string for blank input", () => {
		expect(canonicalStoreName("   ")).toBe("");
	});

	it("is idempotent", () => {
		for (const name of ["MINIPREÇO", "Lidl", "  Pão de Açúcar  "]) {
			const once = canonicalStoreName(name);
			expect(canonicalStoreName(once)).toBe(once);
		}
	});

	it("recomposes a decomposed (NFD) accent onto its base letter", () => {
		// "ç" as "c" + U+0327 COMBINING CEDILLA, the form some OCR/model output
		// can arrive in — SQL compares bytes, not grapheme-equivalence, so this
		// must land on the same precomposed "Ç" a normal scan produces.
		const decomposed = "çontinente";
		expect(canonicalStoreName(decomposed)).toBe(
			canonicalStoreName("çontinente"),
		);
	});
});

describe("displayStoreName", () => {
	it.each([
		["LARKMOOR MARKET", "Larkmoor Market"],
		["MERCEARIA DE SÃO BENTO", "Mercearia de São Bento"],
		["A PADARIA DO BAIRRO", "A Padaria do Bairro"],
		["MINIPREÇO - LOJA 421", "Minipreço - Loja 421"],
		["SAINSBURY'S", "Sainsbury's"],
		["O'BRIEN", "O'Brien"],
		["BP", "BP"],
		["M&S FOODHALL", "M&S Foodhall"],
		["7-ELEVEN", "7-Eleven"],
	])("prints %s as %s", (stored, shown) => {
		expect(displayStoreName(stored)).toBe(shown);
	});

	it("leaves a name written in mixed case alone", () => {
		expect(displayStoreName("Independent / other")).toBe("Independent / other");
	});
});
