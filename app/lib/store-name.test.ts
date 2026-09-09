import { describe, expect, it } from "vitest";
import { normalizeStoreName } from "~/lib/store-name";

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
