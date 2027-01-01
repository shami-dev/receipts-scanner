import { describe, expect, it } from "vitest";
import {
	normalizeProductName,
	pricePerMeasureCents,
	readPackSize,
} from "~/lib/product-name";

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

describe("readPackSize", () => {
	it.each([
		["CHA CAMOMILA 25GRS", "kg", 25_000, "25 g"],
		["OVO CLARA LIQ. PASTEURIZ. 320ML", "l", 320, "320 ml"],
		["OVO CLARA PASTEURIZ.320ML", "l", 320, "320 ml"],
		["BETERRABA EMB. 500 G", "kg", 500_000, "500 g"],
		["AZEITE 75CL", "l", 750, "75 cl"],
		["Água 1,5L", "l", 1_500, "1.5 l"],
		["MACA 1 KG", "kg", 1_000_000, "1 kg"],
		["QUEIJO 45% GORDO 275G", "kg", 275_000, "275 g"],
		["SUMO 1/2 L", "l", 500, "1/2 l"],
		// The zero was read as a letter.
		["AGUA M.O.50L", "l", 500, "0.5 l"],
		["Água O,5L", "l", 500, "0.5 l"],
		["ARROZ O.750 KG", "kg", 750_000, "0.75 kg"],
		// An olive oil, "extra virgem".
		["AZEITE E.V.O.75CL", "l", 750, "75 cl"],
		["BATATA CONS.10KG", "kg", 10_000_000, "10 kg"],
	])("reads %s", (name, per, totalInBaseUnit, label) => {
		expect(readPackSize(name)).toEqual({
			per,
			totalInBaseUnit,
			count: 1,
			drained: false,
			label,
		});
	});

	it.each([
		["AGUA 6X1.5L", 9_000, "6 × 1.5 l"],
		["AGUA 6 x 1,5 L", 9_000, "6 × 1.5 l"],
		["AGUA 1,5L X6", 9_000, "6 × 1.5 l"],
		["CERVEJA 33CLX6", 1_980, "6 × 33 cl"],
		["CERVEJA 6X33CL", 1_980, "6 × 33 cl"],
		["CERVEJA 6*33CL", 1_980, "6 × 33 cl"],
		["CERVEJA 6×33CL", 1_980, "6 × 33 cl"],
	])("counts the whole multipack in %s", (name, totalInBaseUnit, label) => {
		expect(readPackSize(name)).toMatchObject({
			per: "l",
			totalInBaseUnit,
			count: 6,
			label,
		});
	});

	it.each([
		["IOGURTE 4X125G", 500_000],
		["LEITE 1.500 KG", 1_500_000],
		["MANT.250G", 250_000],
		["AZEITONAS 250G*", 250_000],
		["CHOCOLATE MAX500G", 500_000],
	])("still reads %s", (name, totalInBaseUnit) => {
		expect(readPackSize(name)).toMatchObject({ per: "kg", totalInBaseUnit });
	});

	it("takes the drained weight of a jar printed with both", () => {
		expect(readPackSize("PICKLES, 670/370G")).toEqual({
			per: "kg",
			totalInBaseUnit: 370_000,
			count: 1,
			drained: true,
			label: "370 g of 670 g",
		});
	});

	it("reads a size run into the word before it", () => {
		expect(readPackSize("AMENDOA PD200G")).toMatchObject({
			totalInBaseUnit: 200_000,
			label: "200 g",
		});
		expect(readPackSize("VINHO GF75CL")).toMatchObject({
			totalInBaseUnit: 750,
		});
	});

	it("leaves the matching key of a glued size alone", () => {
		// The key is stored: what it recognises can't change.
		expect(normalizeProductName("AMENDOA PD200G")).toBe("AMENDOA PD200G");
	});

	it.each([
		"BANANA",
		"ATUM NATURAL X4",
		"CHOCOLATE 58%",
		"QUEIJO 45% MG",
		"FRANGO 1/4",
		"MANT S/SAL250",
		"AGUA MIN. 0,5",
		// Read from the wrong digit, this would be a five-litre bottle.
		"AGUA1,5L",
		// A shrimp size, not a fraction of a gram.
		"CAMARAO 60/80 G",
		// Doses and protein content, not what the pack weighs.
		"MAGNESIO 500MG",
		"IOGURTE 20G PROTEINA",
		"BARRA PROT. 20G",
		// The price may cover one size or the other, or all of the count.
		"CHOCOLATE 100G + 20G",
		"CERVEJA 6 UN 33CL",
		"ATUM X3 80G",
		"CERVEJA 33CL*6",
		"AGUA PACK6 1.5L",
		"AGUA PACK 6 1.5L",
		"AGUA 6PK 1.5L",
		"IOGURTE 4UNX125G",
		"IOGURTE 4 UNIDS 125G",
		"IOGURTE 125G 4UDS",
		"IOGURTE 125G 4 U",
		"IOGURTE 4 125G",
		"SUMO 0 L",
		// One and a half litres, not half; a kilo, not a gram; 330 ml, not 33 l.
		"SUMO 1 1/2 L",
		"ARROZ 1 500 G",
		"ARROZ 1.000G",
		"AGUA .33L",
		// Half a litre, or fifty.
		"AGUA PET.50L",
		"SUMO,33L",
		"AZEITE E.V.O.5L",
		"AGUA ,5L",
		// The top of a range: a baby's weight, an egg class, a dog's.
		"FRALDAS T4 9-14KG",
		"OVOS M 53-63G",
		"RACAO CAO 10 A 25KG",
		// There's more in the pack than this.
		"CHOCOLATE 100G+20% GRATIS",
		// Roughly a kilo: the packs vary.
		"FRANGO APROX 1KG",
		"FRANGO +-1.2KG",
	])("reads no size in %s", (name) => {
		expect(readPackSize(name)).toBeNull();
	});
});

describe("pricePerMeasureCents", () => {
	it.each([
		["CHA CAMOMILA 25GRS", 150, 6_000],
		["OVO CLARA 320ML", 127, 397],
		["AZEITE 75CL", 749, 999],
		["AGUA 6X1.5L", 234, 26],
		["PICKLES 670/370G", 189, 511],
	])("prices %s at %i cents", (name, packPriceCents, expected) => {
		const size = readPackSize(name);
		if (size === null) throw new Error(`no size read in ${name}`);
		expect(pricePerMeasureCents(packPriceCents, size)).toBe(expected);
	});
});
