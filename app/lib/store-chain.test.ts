import { describe, expect, it } from "vitest";
import {
	buildChainBreakdown,
	buildStoreTableRows,
	chainOf,
	describeChainCount,
	INDEPENDENT_ROW_LABEL,
	isKnownChain,
	KNOWN_CHAIN_NAMES,
	type StoreSpendInput,
} from "~/lib/store-chain";

describe("chainOf", () => {
	it("folds legacy branch strings onto one chain", () => {
		expect(chainOf("PINGO DOCE - LOJA 0421")).toBe("Pingo Doce");
		expect(chainOf("Continente Bom Dia Benfica")).toBe("Continente");
		expect(chainOf("LIDL PORTO 12")).toBe("Lidl");
	});

	it("is case- and accent-insensitive", () => {
		expect(chainOf("minipreço")).toBe("Minipreço");
		expect(chainOf("INTERMARCHÉ CONTACT")).toBe("Intermarché");
	});

	it("maps a renamed chain onto its current name", () => {
		expect(chainOf("Jumbo Cascais")).toBe("Auchan");
	});

	it("keeps an unknown name as itself, trimmed", () => {
		expect(chainOf("  Frutaria do Bairro  ")).toBe("Frutaria do Bairro");
		expect(chainOf("Talho Silva")).toBe("Talho Silva");
	});

	it("matches a needle only as whole tokens", () => {
		// "SPAR" must not fire on a word that merely contains it.
		expect(chainOf("Esparguetaria Central")).toBe("Esparguetaria Central");
	});

	it("never returns an empty string for a non-empty input", () => {
		expect(chainOf("   ")).toBe("");
		expect(chainOf("!!!")).toBe("!!!");
	});
});

const input = (
	storeName: string,
	totalCents: number,
	receiptCount: number,
	itemCount = 0,
): StoreSpendInput => ({ storeName, totalCents, receiptCount, itemCount });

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
	it("folds branches, ranks by spend, and reconciles to the input total", () => {
		const { rows, totalCents } = buildChainBreakdown([
			input("PINGO DOCE - LOJA 1", 3000, 3, 21),
			input("Pingo Doce Almada", 2000, 2, 14),
			input("Continente Colombo", 6000, 4, 52),
			input("Lidl Braga", 1500, 2, 9),
		]);

		expect(totalCents).toBe(12_500);
		expect(rows.map((r) => r.name)).toEqual([
			"Continente",
			"Pingo Doce",
			"Lidl",
		]);
		const pingoDoce = rows.find((r) => r.name === "Pingo Doce");
		expect(pingoDoce).toMatchObject({
			totalCents: 5000,
			receiptCount: 5,
			itemCount: 35,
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

		expect(rows.map((r) => r.name)).toContain("Aldi");
		expect(rows.every((r) => !r.grouped)).toBe(true);
	});

	it("collapses two or more sub-threshold independents into the grouped row", () => {
		const { rows, totalCents } = buildChainBreakdown([
			input("Continente Colombo", 80_000, 30),
			input("Frutaria A", 1000, 1, 3),
			input("Talho B", 1200, 1, 2),
			input("Padaria C", 800, 1, 4),
		]);

		const grouped = rows.find((r) => r.grouped);
		expect(grouped).toMatchObject({
			name: INDEPENDENT_ROW_LABEL,
			totalCents: 3000,
			receiptCount: 3,
			itemCount: 9,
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

describe("describeChainCount", () => {
	it("names independents alongside the chain count", () => {
		const { rows } = buildChainBreakdown([
			input("Continente C", 6000, 4),
			input("Lidl B", 4000, 3),
			input("Frutaria A", 200, 1),
			input("Talho B", 200, 1),
		]);
		expect(describeChainCount(rows)).toBe("2 chains + independents");
	});

	it("drops the plural and the independents clause when neither applies", () => {
		const { rows } = buildChainBreakdown([input("Lidl B", 4000, 3)]);
		expect(describeChainCount(rows)).toBe("1 chain");
	});

	it("says so when there are no recognised chains at all", () => {
		const { rows } = buildChainBreakdown([
			input("Frutaria A", 500, 1),
			input("Talho B", 500, 1),
		]);
		expect(describeChainCount(rows)).toBe("independent shops only");
	});
});

describe("buildStoreTableRows", () => {
	it("derives per-trip spend, basket size and share, keeping spend order", () => {
		const rows = buildStoreTableRows(
			buildChainBreakdown([
				input("PINGO DOCE - LOJA 1", 3000, 3, 30),
				input("Pingo Doce Almada", 2000, 2, 15),
				input("Lidl Braga", 1000, 1, 7),
			]),
		);

		expect(rows.map((r) => r.name)).toEqual(["Pingo Doce", "Lidl"]);
		expect(rows[0]).toMatchObject({
			totalCents: 5000,
			receiptCount: 5,
			perTripCents: 1000,
			itemsPerTrip: 9,
		});
		expect(rows[1].perTripCents).toBe(1000);
		// Shares are of the period's store spend, which is the period's total.
		expect(rows.reduce((sum, r) => sum + r.sharePercent, 0)).toBeCloseTo(100);
	});

	it("rounds an uneven per-trip average to the cent", () => {
		const [row] = buildStoreTableRows(
			buildChainBreakdown([input("Lidl Braga", 1000, 3, 9)]),
		);
		expect(row.perTripCents).toBe(333);
	});

	it("leaves basket size null when no lines are on record", () => {
		const [row] = buildStoreTableRows(
			buildChainBreakdown([input("Lidl Braga", 1000, 2)]),
		);
		expect(row.itemsPerTrip).toBeNull();
	});

	it("carries the grouped tail through with its own averages", () => {
		const rows = buildStoreTableRows(
			buildChainBreakdown([
				input("Continente C", 90_000, 30, 600),
				input("Frutaria A", 900, 1, 3),
				input("Talho B", 800, 1, 1),
			]),
		);

		const grouped = rows.find((r) => r.grouped);
		expect(grouped).toMatchObject({
			name: INDEPENDENT_ROW_LABEL,
			shopCount: 2,
			perTripCents: 850,
			itemsPerTrip: 2,
		});
	});

	it("returns nothing for an empty breakdown", () => {
		expect(buildStoreTableRows({ rows: [], totalCents: 0 })).toEqual([]);
	});
});
