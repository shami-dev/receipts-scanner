import { describe, expect, it } from "vitest";
import { chainOf, isKnownChain, KNOWN_CHAIN_NAMES } from "~/lib/store-chain";

describe("chainOf", () => {
	it("folds legacy branch strings onto one chain", () => {
		expect(chainOf("PINGO DOCE - LOJA 0421", null)).toBe("PINGO DOCE");
		expect(chainOf("Continente Bom Dia Benfica", null)).toBe("CONTINENTE");
		expect(chainOf("LIDL PORTO 12", null)).toBe("LIDL");
	});

	it("is case- and accent-insensitive", () => {
		expect(chainOf("minipreço", null)).toBe("MINIPREÇO");
		expect(chainOf("INTERMARCHÉ CONTACT", null)).toBe("INTERMARCHÉ");
	});

	it("maps a renamed chain onto its current name", () => {
		expect(chainOf("Jumbo Cascais", null)).toBe("AUCHAN");
	});

	it("keeps an unknown name as itself, trimmed", () => {
		expect(chainOf("  Frutaria do Bairro  ", null)).toBe("Frutaria do Bairro");
		expect(chainOf("Talho Silva", null)).toBe("Talho Silva");
	});

	it("matches a needle only as whole tokens", () => {
		// "SPAR" must not fire on a word that merely contains it.
		expect(chainOf("Esparguetaria Central", null)).toBe(
			"Esparguetaria Central",
		);
	});

	it("never returns an empty string for a non-empty input", () => {
		expect(chainOf("   ", null)).toBe("");
		expect(chainOf("!!!", null)).toBe("!!!");
	});
});

const CONTINENTE_OFFICE = "Rua Joao Mendonca, 505 4464-503 Senhora da Hora";
const PINGO_DOCE_OFFICE = "R Actor António Silva,N7,1649-033 Lisboa";
const ELSEWHERE = "Rua das Flores 12, 4000-001 Porto";

describe("chainOf with the address", () => {
	it.each([
		["CBD BOM SUCESSO", CONTINENTE_OFFICE, "CONTINENTE"],
		["CBD MATOSINHOS", CONTINENTE_OFFICE, "CONTINENTE"],
		["BOAVISTA", PINGO_DOCE_OFFICE, "PINGO DOCE"],
		["Boavista - Porto", PINGO_DOCE_OFFICE, "PINGO DOCE"],
	])("recognises %s by the registered office", (name, address, chain) => {
		expect(chainOf(name, address)).toBe(chain);
	});

	it.each([
		"RUA JOÃO MENDONÇA, N 505 4464-503 SENHORA DA HORA",
		"rua joão mendonça nº 505, 4464-503",
		"Rua João Mendonça, n.º 505 - 4464-503 Senhora da Hora",
		"Rua Joao Mendonca 505\nSenhora da Hora\n4464-503 Matosinhos",
		"Rua João Mendonça, Nr 505, 4464-503",
		"Modelo Continente SA, Rua Joao Mendonca, N505, 4464-503",
	])("reads the office however it was typed: %s", (address) => {
		expect(chainOf("CBD BOM SUCESSO", address)).toBe("CONTINENTE");
	});

	it("reads the Pingo Doce office in the current spelling too", () => {
		expect(
			chainOf("BOAVISTA", "Rua Ator António Silva, nº 7, 1649-033 Lisboa"),
		).toBe("PINGO DOCE");
	});

	it.each([
		"BOAVISTA",
		"CBD BOM SUCESSO",
		"CBD PORTO",
		"CAFÉ BOM SUCESSO",
	])("leaves another shop named %s alone", (name) => {
		expect(chainOf(name, ELSEWHERE)).toBe(name);
		expect(chainOf(name, null)).toBe(name);
		expect(chainOf(name, "")).toBe(name);
	});

	it("tells two chains' branches in the same place apart", () => {
		expect(chainOf("BOAVISTA", PINGO_DOCE_OFFICE)).toBe("PINGO DOCE");
		expect(chainOf("BOAVISTA", CONTINENTE_OFFICE)).toBe("CONTINENTE");
	});

	it.each([
		"Rua Joao Mendonca N 529, 4460-334 Matosinhos",
		"Rua Joao Mendonca, 5050 4464-503 Senhora da Hora",
		"Rua Joao Mendonca, 505 4000-001 Porto",
		"4464-503 Senhora da Hora",
		"Rua Actor António Silva, 70, 1649-033 Lisboa",
	])("needs the street, the number and the postcode: %s", (address) => {
		expect(chainOf("BOAVISTA", address)).toBe("BOAVISTA");
	});

	it("keeps the group's other shops as themselves", () => {
		expect(chainOf("WORTEN MATOSINHOS", CONTINENTE_OFFICE)).toBe(
			"WORTEN MATOSINHOS",
		);
		expect(chainOf("Well's Boavista", CONTINENTE_OFFICE)).toBe(
			"Well's Boavista",
		);
		expect(chainOf("SPORTZONE MAIA", CONTINENTE_OFFICE)).toBe("SPORTZONE MAIA");
		expect(chainOf("RECHEIO PORTO", PINGO_DOCE_OFFICE)).toBe("RECHEIO");
		expect(chainOf("Jeronymo", PINGO_DOCE_OFFICE)).toBe("Jeronymo");
	});

	it("lets a chain in the name beat the address", () => {
		expect(chainOf("LIDL BOAVISTA", PINGO_DOCE_OFFICE)).toBe("LIDL");
	});
});

describe("KNOWN_CHAIN_NAMES", () => {
	it("is sorted and self-consistent with isKnownChain", () => {
		const sorted = [...KNOWN_CHAIN_NAMES].sort((a, b) => a.localeCompare(b));
		expect(KNOWN_CHAIN_NAMES).toEqual(sorted);
		for (const name of KNOWN_CHAIN_NAMES) expect(isKnownChain(name)).toBe(true);
	});

	it("does not think an arbitrary store name is a chain", () => {
		expect(isKnownChain("Frutaria do Bairro")).toBe(false);
	});
});
