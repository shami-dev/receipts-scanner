import { describe, expect, it } from "vitest";
import {
	buildChainBreakdown,
	buildStoreTableRows,
	chainOf,
	INDEPENDENT_ROW_LABEL,
	isKnownChain,
	KNOWN_CHAIN_NAMES,
	matchesStoreSearch,
	type StoreSpendInput,
} from "~/lib/store-chain";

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

describe("matchesStoreSearch", () => {
	const bomDia = { name: "CBD BOM SUCESSO", address: CONTINENTE_OFFICE };

	it.each([
		"continente",
		"Contin",
		"CBD",
		"bom sucesso",
		"  sucesso ",
		"continente bom sucesso",
		"continente - bom sucesso",
	])("finds a branch by its chain or its own name: %s", (query) => {
		expect(matchesStoreSearch(bomDia, query)).toBe(true);
	});

	it("needs every word", () => {
		expect(matchesStoreSearch(bomDia, "continente colombo")).toBe(false);
		expect(matchesStoreSearch(bomDia, "pingo doce")).toBe(false);
	});

	it("ignores case, accents and punctuation on both sides", () => {
		const store = { name: "MINIPREÇO - SÃO BENTO", address: null };
		expect(matchesStoreSearch(store, "minipreco sao")).toBe(true);
		expect(matchesStoreSearch(store, "Minipreço, São")).toBe(true);
	});

	it("finds a name with an apostrophe or dots typed either way", () => {
		const wells = { name: "WELL'S BOAVISTA", address: null };
		expect(matchesStoreSearch(wells, "wells")).toBe(true);
		expect(matchesStoreSearch(wells, "well's")).toBe(true);
		const leclerc = { name: "E.LECLERC", address: null };
		expect(matchesStoreSearch(leclerc, "eleclerc")).toBe(true);
	});

	it("still finds a renamed chain by its old and its current name", () => {
		const store = { name: "JUMBO CASCAIS", address: null };
		expect(matchesStoreSearch(store, "jumbo")).toBe(true);
		expect(matchesStoreSearch(store, "auchan")).toBe(true);
	});

	it("doesn't find a same-named shop by the chain", () => {
		expect(
			matchesStoreSearch({ name: "BOAVISTA", address: ELSEWHERE }, "pingo"),
		).toBe(false);
	});

	it("finds everything for a query with nothing to match on", () => {
		expect(matchesStoreSearch(bomDia, "")).toBe(true);
		expect(matchesStoreSearch(bomDia, " - ")).toBe(true);
	});
});

const input = (
	storeName: string,
	totalCents: number,
	receiptCount: number,
	storeAddress: string | null = null,
): StoreSpendInput => ({
	storeName,
	storeAddress,
	totalCents,
	receiptCount,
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

describe("buildChainBreakdown", () => {
	it("counts a branch known only by its office under its chain", () => {
		const { rows, totalCents } = buildChainBreakdown([
			input("CONTINENTE", 3000, 2),
			input("CBD BOM SUCESSO", 2000, 10, CONTINENTE_OFFICE),
			input("BOAVISTA", 1000, 1, ELSEWHERE),
		]);
		expect(totalCents).toBe(6000);
		expect(
			rows.map((r) => [r.name, r.totalCents, r.receiptCount, r.shopCount]),
		).toEqual([
			["CONTINENTE", 5000, 12, 2],
			["BOAVISTA", 1000, 1, 1],
		]);
	});

	it("folds branches, ranks by spend, and reconciles to the input total", () => {
		const { rows, totalCents } = buildChainBreakdown([
			input("PINGO DOCE - LOJA 1", 3000, 3),
			input("Pingo Doce Almada", 2000, 2),
			input("Continente Colombo", 6000, 4),
			input("Lidl Braga", 1500, 2),
		]);

		expect(totalCents).toBe(12_500);
		expect(rows.map((r) => r.name)).toEqual([
			"CONTINENTE",
			"PINGO DOCE",
			"LIDL",
		]);
		const pingoDoce = rows.find((r) => r.name === "PINGO DOCE");
		expect(pingoDoce).toMatchObject({
			totalCents: 5000,
			receiptCount: 5,
			shopCount: 2,
			grouped: false,
		});
		expect(rows.reduce((sum, r) => sum + r.totalCents, 0)).toBe(totalCents);
	});

	it("keeps a recognised chain however small its share", () => {
		const { rows } = buildChainBreakdown([
			input("Continente Colombo", 99_000, 40),
			input("Aldi Seixal", 1000, 1),
		]);

		expect(rows.map((r) => r.name)).toContain("ALDI");
		expect(rows.every((r) => !r.grouped)).toBe(true);
	});

	it("collapses two or more sub-threshold independents into the grouped row", () => {
		const { rows, totalCents } = buildChainBreakdown([
			input("Continente Colombo", 80_000, 30),
			input("Frutaria A", 1000, 1),
			input("Talho B", 1200, 1),
			input("Padaria C", 800, 1),
		]);

		const grouped = rows.find((r) => r.grouped);
		expect(grouped).toMatchObject({
			name: INDEPENDENT_ROW_LABEL,
			totalCents: 3000,
			receiptCount: 3,
			shopCount: 3,
		});
		expect(rows[rows.length - 1]).toBe(grouped);
		expect(rows.reduce((sum, r) => sum + r.totalCents, 0)).toBe(totalCents);
	});

	it("leaves a lone sub-threshold independent as its own named row", () => {
		const { rows } = buildChainBreakdown([
			input("Continente Colombo", 80_000, 30),
			input("Frutaria do Bairro", 1000, 1),
		]);

		const independent = rows.find((r) => r.name === "Frutaria do Bairro");
		expect(independent).toMatchObject({ grouped: false, shopCount: 1 });
		expect(rows.some((r) => r.grouped)).toBe(false);
	});

	it("promotes an independent above the threshold to its own row", () => {
		const { rows } = buildChainBreakdown([
			input("Continente Colombo", 50_000, 20),
			input("Big Local Market", 40_000, 15),
			input("Frutaria A", 500, 1),
			input("Talho B", 500, 1),
		]);

		expect(rows.find((r) => r.name === "Big Local Market")).toMatchObject({
			grouped: false,
		});
		expect(rows.find((r) => r.grouped)).toMatchObject({ totalCents: 1000 });
	});

	it("returns nothing for no input", () => {
		expect(buildChainBreakdown([])).toEqual({ rows: [], totalCents: 0 });
	});
});

describe("buildStoreTableRows", () => {
	it("ranks non-grouped rows 1..n in spend order, keeping share", () => {
		const rows = buildStoreTableRows(
			buildChainBreakdown([
				input("PINGO DOCE - LOJA 1", 3000, 3),
				input("Pingo Doce Almada", 2000, 2),
				input("Lidl Braga", 1000, 1),
			]),
		);

		expect(rows.map((r) => r.name)).toEqual(["PINGO DOCE", "LIDL"]);
		expect(rows[0]).toMatchObject({
			totalCents: 5000,
			receiptCount: 5,
			rank: 1,
		});
		expect(rows[1].rank).toBe(2);
		// Shares are of the period's store spend, which is the period's total.
		expect(rows.reduce((sum, r) => sum + r.sharePercent, 0)).toBeCloseTo(100);
	});

	it("gives the grouped tail row a null rank, skipped by the sequence", () => {
		const rows = buildStoreTableRows(
			buildChainBreakdown([
				input("Continente C", 90_000, 30),
				input("Frutaria A", 900, 1),
				input("Talho B", 800, 1),
			]),
		);

		const grouped = rows.find((r) => r.grouped);
		expect(grouped).toMatchObject({ name: INDEPENDENT_ROW_LABEL, rank: null });
		expect(rows.find((r) => !r.grouped)?.rank).toBe(1);
	});

	it("ranks nothing when every row is the grouped tail", () => {
		// No recognised chain, and no single independent reaches the 5% tail
		// threshold on its own — 25 equal-size stores at 4% share each.
		const rows = buildStoreTableRows(
			buildChainBreakdown(
				Array.from({ length: 25 }, (_, i) => input(`Store ${i}`, 100, 1)),
			),
		);

		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ name: INDEPENDENT_ROW_LABEL, rank: null });
	});

	it("still ranks a lone independent that keeps its own row", () => {
		const rows = buildStoreTableRows(
			buildChainBreakdown([
				input("Continente C", 80_000, 30),
				input("Frutaria do Bairro", 1000, 1),
			]),
		);

		const independent = rows.find((r) => r.name === "Frutaria do Bairro");
		expect(independent).toMatchObject({ grouped: false, rank: 2 });
	});

	it("returns nothing for an empty breakdown", () => {
		expect(buildStoreTableRows({ rows: [], totalCents: 0 })).toEqual([]);
	});
});
