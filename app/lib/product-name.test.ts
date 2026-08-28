import { describe, expect, it } from "vitest";
import { normalizeProductName } from "~/lib/product-name";

/**
 * The strings here are written to exercise a rule, not copied from the gold
 * set — the corpus is gitignored and its receipts are real purchases.
 */

describe("normalizeProductName", () => {
	it("uppercases and strips accents", () => {
		expect(normalizeProductName("Pêssego Amarelo")).toBe("PESSEGO AMARELO");
		expect(normalizeProductName("pessego amarelo")).toBe("PESSEGO AMARELO");
	});

	it("collapses punctuation and repeated whitespace", () => {
		expect(normalizeProductName("  BATATA-DOCE   ROXA/BIO ")).toBe(
			"BATATA DOCE ROXA BIO",
		);
		expect(normalizeProductName("+PROT BAUNILHA")).toBe("PROT BAUNILHA");
	});

	it("writes one pack size the same way however it is spelled", () => {
		// The base unit is the smallest of its dimension, so every size is a
		// whole number of them and the key never carries a decimal point.
		for (const name of [
			"MIRTILO 500 G",
			"MIRTILO 500G",
			"MIRTILO 500GR",
			"MIRTILO 0,5 KG",
			"MIRTILO 0.5KG",
			"MIRTILO 500000 MG",
		]) {
			expect(normalizeProductName(name)).toBe("MIRTILO 500000MG");
		}
	});

	it("finds a pack size that a promo marker touches", () => {
		// The pack-size pass runs before punctuation is collapsed, so a size
		// it misses here is never reconsidered — and two printings of one
		// product would become two products.
		for (const name of [
			"AZEITE 1 L",
			"AZEITE 1L*",
			"AZEITE [1L]",
			"AZEITE 1L+",
		]) {
			expect(normalizeProductName(name)).toBe("AZEITE 1000ML");
		}
	});

	it("keeps two pack sizes of one product apart", () => {
		// The expensive mistake: a 250 g coffee and a 1 kg coffee are
		// different products, and merging them here cannot be undone.
		expect(normalizeProductName("CAFE MARCA 250 G")).toBe(
			"CAFE MARCA 250000MG",
		);
		expect(normalizeProductName("CAFE MARCA 1 KG")).toBe(
			"CAFE MARCA 1000000MG",
		);
		expect(normalizeProductName("OVOS CLASSE M 6 UN")).toBe(
			"OVOS CLASSE M 6UN",
		);
		expect(normalizeProductName("OVOS CLASSE M 12 UN")).toBe(
			"OVOS CLASSE M 12UN",
		);
	});

	it("converts volumes to one base unit", () => {
		expect(normalizeProductName("SUMO LARANJA 0,5 L")).toBe(
			"SUMO LARANJA 500ML",
		);
		expect(normalizeProductName("SUMO LARANJA 0.5 L")).toBe(
			"SUMO LARANJA 500ML",
		);
		expect(normalizeProductName("SUMO LARANJA 500ML")).toBe(
			"SUMO LARANJA 500ML",
		);
		expect(normalizeProductName("REFRIGERANTE 33CL")).toBe(
			"REFRIGERANTE 330ML",
		);
		expect(normalizeProductName("CERVEJA 6X33CL")).toBe("CERVEJA 6X330ML");
		expect(normalizeProductName("Cerveja 6 x 33 cl")).toBe("CERVEJA 6X330ML");
		// A chained multiplier converges on the same key from either spelling.
		expect(normalizeProductName("PACK 4X6X33CL")).toBe("PACK 4X6X330ML");
		expect(normalizeProductName("PACK 4 X 6 X 33CL")).toBe("PACK 4X6X330ML");
		// The multiplier can sit on either side of the pack size.
		expect(normalizeProductName("PACK6X33CL")).toBe("PACK6X330ML");
		expect(normalizeProductName("CERVEJA 33CL X6")).toBe("CERVEJA 330ML X6");
	});

	it("reads two numbers over a slash as a fraction only when it is one", () => {
		// Half a litre...
		expect(normalizeProductName("SUMO LARANJA 1/2 L")).toBe(
			"SUMO LARANJA 500ML",
		);
		// ...but a jar's gross and drained weights are not 670/370 grams.
		expect(normalizeProductName("PEPINOS, 670/370G")).toBe("PEPINOS 670000MG");
	});

	it("finds a pack size that a comma separates from the name", () => {
		expect(normalizeProductName("Queijo Fresco Marca, 275g")).toBe(
			"QUEIJO FRESCO MARCA 275000MG",
		);
	});

	it("removes a bare trailing KG, which is a column and not a name", () => {
		expect(normalizeProductName("Banana kg")).toBe("BANANA");
		expect(normalizeProductName("NOZ BIO - KG")).toBe("NOZ BIO");
	});

	it("keeps a bare trailing G or L, which are ambiguous", () => {
		// An egg size class, not a litre.
		expect(normalizeProductName("12 OVOS CLASSE L")).toBe("12 OVOS CLASSE L");
	});

	it("keeps a number that no unit follows", () => {
		expect(normalizeProductName("TOMATE ALONGADO 47/5")).toBe(
			"TOMATE ALONGADO 47 5",
		);
	});

	it("keeps a trailing letter-number tag that multiplies nothing", () => {
		expect(normalizeProductName("ATUM AZEITE X4")).toBe("ATUM AZEITE X4");
	});

	it("keeps a unit that is part of a word", () => {
		expect(normalizeProductName("MANTEIGA S/SAL250")).toBe("MANTEIGA S SAL250");
	});

	it("does not read a word ending in X as a multipack multiplier", () => {
		// `X` is the one letter that can bound a pack size, so a word ending
		// in one would otherwise donate its digits to a size that is really a
		// product code.
		expect(normalizeProductName("MAX250G")).toBe("MAX250G");
		expect(normalizeProductName("BOX33CL")).toBe("BOX33CL");
		expect(normalizeProductName("LATEX5UN")).toBe("LATEX5UN");
	});

	it("does not invent a size from the tail of a decimal", () => {
		// `AGUA1,5L` must not be read as five litres. Failing to recognise a
		// size is recoverable; recording a wrong one is not.
		expect(normalizeProductName("AGUA1,5L")).toBe("AGUA1 5L");
		expect(normalizeProductName("AGUA 1,5L")).toBe("AGUA 1500ML");
	});

	it("keys a size below one base unit without splitting on its decimal", () => {
		// Nothing is sold by the half-milligram, so both spellings collapsing
		// onto one key merges sizes that do not exist — where putting the raw
		// text back would give the two spellings two different keys.
		expect(normalizeProductName("VITAMINA 0,4 MG")).toBe("VITAMINA 0MG");
		expect(normalizeProductName("VITAMINA 0,4MG")).toBe("VITAMINA 0MG");
	});

	it("agrees with itself on a percentage it does not read as a size", () => {
		// `MG` here is `matéria gorda`, on every Portuguese cheese line. The
		// pack-size pass runs before punctuation is collapsed, so it never
		// sees the pair — the point is only that both spellings agree.
		expect(normalizeProductName("QUEIJO 45% MG")).toBe("QUEIJO 45 MG");
		expect(normalizeProductName("QUEIJO 45%MG")).toBe("QUEIJO 45 MG");
	});

	it("does not stem, so a plural stays a different key", () => {
		expect(normalizeProductName("MIRTILOS")).not.toBe(
			normalizeProductName("MIRTILO"),
		);
	});

	it("returns an empty key only when there is nothing to key on", () => {
		expect(normalizeProductName("---")).toBe("");
		expect(normalizeProductName("")).toBe("");
	});

	it("returns a key it produced unchanged", () => {
		for (const name of [
			"Pêssego Paraguaio 500 g",
			"Banana kg",
			"SUMO LARANJA 1/2 L",
			"SUMO LARANJA 1/3 L",
			"VITAMINA 250MG",
			"VITAMINA 0,4 MG",
			"MAX250G",
			"AGUA 1,5L",
			"CERVEJA 33CL X6",
			"AZEITE 1L*",
			"PACK 4 X 6 X 33CL",
			"12 OVOS CLASSE L",
		]) {
			const once = normalizeProductName(name);
			expect(normalizeProductName(once)).toBe(once);
		}
	});
});
