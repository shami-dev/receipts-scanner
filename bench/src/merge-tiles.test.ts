import { describe, expect, it } from "vitest";
import type { AdapterResult, AdapterUsage } from "./adapters/types";
import {
	mergeTiledLines,
	mergeTiledReceipts,
	mergeTiledResults,
	mergeTileUsage,
} from "./merge-tiles";
import type { CanonicalLine, CanonicalReceipt } from "./schema";

function line(overrides: Partial<CanonicalLine> = {}): CanonicalLine {
	const gross = overrides.grossPriceCents ?? 100;
	const discount = overrides.discountCents ?? 0;
	return {
		rawName: "PRODUTO ALFA",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: gross,
		grossPriceCents: gross,
		discountCents: discount,
		totalPriceCents: gross - discount,
		taxClass: "A",
		taxRatePercent: 23,
		...overrides,
	};
}

function receipt(
	items: CanonicalLine[],
	overrides: Partial<CanonicalReceipt> = {},
): CanonicalReceipt {
	return {
		store: { name: "Loja Sintetica", address: "Rua Ficticia 1, Lisboa" },
		transactionDate: "2026-03-04T17:45:00",
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		totalPaidCents: items.reduce((sum, item) => sum + item.totalPriceCents, 0),
		items,
		...overrides,
	};
}

describe("mergeTileUsage", () => {
	it("sums tokens and cost across tiles", () => {
		const usages: AdapterUsage[] = [
			{ inputTokens: 100, outputTokens: 20, costUsd: 0.01 },
			{ inputTokens: 150, outputTokens: 30, costUsd: 0.015 },
		];
		expect(mergeTileUsage(usages)).toEqual({
			inputTokens: 250,
			outputTokens: 50,
			pages: undefined,
			costUsd: 0.025,
		});
	});

	it("returns undefined when every tile reported no usage", () => {
		expect(mergeTileUsage([undefined, undefined])).toBeUndefined();
	});

	it("sums only the defined tiles when some report no usage", () => {
		const usages: (AdapterUsage | undefined)[] = [
			{ inputTokens: 100, costUsd: 0.01 },
			undefined,
			{ inputTokens: 50, costUsd: 0.005 },
		];
		expect(mergeTileUsage(usages)).toEqual({
			inputTokens: 150,
			outputTokens: undefined,
			pages: undefined,
			costUsd: 0.015,
		});
	});
});

describe("mergeTiledLines", () => {
	const convention = "gross-and-discount" as const;

	it("keeps every line when tiles do not overlap in content", () => {
		const merged = mergeTiledLines(
			[
				[line({ rawName: "PRODUTO ALFA", grossPriceCents: 100 })],
				[line({ rawName: "PRODUTO BETA", grossPriceCents: 200 })],
			],
			convention,
		);
		expect(merged.map((l) => l.rawName)).toEqual([
			"PRODUTO ALFA",
			"PRODUTO BETA",
		]);
	});

	it("drops a line re-read in the next tile's overlap band", () => {
		const shared = line({ rawName: "PRODUTO GAMA", grossPriceCents: 350 });
		const merged = mergeTiledLines(
			[
				[line({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }), shared],
				[shared, line({ rawName: "PRODUTO BETA", grossPriceCents: 200 })],
			],
			convention,
		);
		expect(merged.map((l) => l.rawName)).toEqual([
			"PRODUTO ALFA",
			"PRODUTO GAMA",
			"PRODUTO BETA",
		]);
	});

	it("tolerates small cross-tile price jitter on the same line", () => {
		const merged = mergeTiledLines(
			[
				[line({ rawName: "PRODUTO GAMA", grossPriceCents: 350 })],
				[line({ rawName: "PRODUTO GAMA", grossPriceCents: 352 })],
			],
			convention,
		);
		expect(merged).toHaveLength(1);
	});

	it("tolerates the wider cross-tile OCR jitter a real dev run turned up (a thermal-photo line read as 221 and 254 cents)", () => {
		const merged = mergeTiledLines(
			[
				[line({ rawName: "PRODUTO EPSILON", grossPriceCents: 221 })],
				[line({ rawName: "PRODUTO EPSILON", grossPriceCents: 254 })],
			],
			convention,
		);
		expect(merged).toHaveLength(1);
	});

	it("keeps both lines when the name matches but the price is genuinely different", () => {
		const merged = mergeTiledLines(
			[
				[line({ rawName: "CATEGORIA OPACA", grossPriceCents: 199 })],
				[line({ rawName: "CATEGORIA OPACA", grossPriceCents: 899 })],
			],
			convention,
		);
		expect(merged).toHaveLength(2);
	});

	it("keeps both lines when the price matches but the name is genuinely different", () => {
		const merged = mergeTiledLines(
			[
				[line({ rawName: "PRODUTO ALFA", grossPriceCents: 199 })],
				[line({ rawName: "PRODUTO ZETA", grossPriceCents: 199 })],
			],
			convention,
		);
		expect(merged).toHaveLength(2);
	});
});

describe("mergeTiledReceipts", () => {
	const convention = "gross-and-discount" as const;

	it("takes header fields from the first tile and totals from the last", () => {
		const top = receipt([line({ rawName: "PRODUTO ALFA" })], {
			store: { name: "LOJA TOPO", address: "Rua Topo 1" },
			transactionDate: "2026-03-04T09:00:00",
			totalPaidCents: 999999, // a middle/top tile has no total in view — this is a guess, and must be ignored
		});
		const bottom = receipt([line({ rawName: "PRODUTO BETA" })], {
			store: { name: "LOJA RODAPE", address: "Rua Rodape 1" },
			transactionDate: "2026-03-04T09:00:05",
			totalPaidCents: 500,
			totalSavingsCents: 42,
		});

		const merged = mergeTiledReceipts([top, bottom], convention);

		expect(merged.store.name).toBe("LOJA TOPO");
		expect(merged.transactionDate).toBe("2026-03-04T09:00:00");
		expect(merged.totalPaidCents).toBe(500);
		expect(merged.totalSavingsCents).toBe(42);
	});

	it("takes the last defined optional footer field across more than two tiles", () => {
		const t1 = receipt([line()], { totalSavingsCents: undefined });
		const t2 = receipt([line()], { totalSavingsCents: 10 });
		const t3 = receipt([line()], { totalSavingsCents: undefined });

		const merged = mergeTiledReceipts([t1, t2, t3], convention);
		expect(merged.totalSavingsCents).toBe(10);
	});

	it("merges lines across all tiles in order, deduped", () => {
		const shared = line({ rawName: "PRODUTO GAMA", grossPriceCents: 350 });
		const t1 = receipt([line({ rawName: "PRODUTO ALFA" }), shared]);
		const t2 = receipt([shared, line({ rawName: "PRODUTO BETA" })]);

		const merged = mergeTiledReceipts([t1, t2], convention);
		expect(merged.items.map((l) => l.rawName)).toEqual([
			"PRODUTO ALFA",
			"PRODUTO GAMA",
			"PRODUTO BETA",
		]);
	});
});

describe("mergeTiledResults", () => {
	const convention = "gross-and-discount" as const;

	function extracted(
		r: CanonicalReceipt,
		usage: AdapterUsage,
		latencyMs: number,
	): AdapterResult {
		return { raw: { tile: true }, receipt: r, usage, latencyMs };
	}

	it("sums latency and usage across tiles and merges the receipts", () => {
		const t1 = extracted(
			receipt([line({ rawName: "PRODUTO ALFA" })], { totalPaidCents: 111 }),
			{ inputTokens: 100, costUsd: 0.01 },
			500,
		);
		const t2 = extracted(
			receipt([line({ rawName: "PRODUTO BETA" })], { totalPaidCents: 200 }),
			{ inputTokens: 120, costUsd: 0.012 },
			600,
		);

		const merged = mergeTiledResults([t1, t2], convention);

		expect(merged.latencyMs).toBe(1100);
		expect(merged.usage).toEqual({
			inputTokens: 220,
			outputTokens: undefined,
			pages: undefined,
			costUsd: 0.022,
		});
		expect(merged.receipt?.totalPaidCents).toBe(200);
		expect(merged.receipt?.items.map((l) => l.rawName)).toEqual([
			"PRODUTO ALFA",
			"PRODUTO BETA",
		]);
		expect(merged.failure).toBeUndefined();
	});

	it("merges the tiles that succeeded when some tiles hard-fail", () => {
		const ok = extracted(
			receipt([line({ rawName: "PRODUTO ALFA" })]),
			{ costUsd: 0.01 },
			300,
		);
		const failed: AdapterResult = {
			raw: { error: "boom" },
			receipt: null,
			failure: { kind: "transport", message: "boom" },
			latencyMs: 400,
		};

		const merged = mergeTiledResults([ok, failed], convention);
		expect(merged.receipt).not.toBeNull();
		expect(merged.receipt?.items.map((l) => l.rawName)).toEqual([
			"PRODUTO ALFA",
		]);
		expect(merged.latencyMs).toBe(700);
		expect(merged.failure).toBeUndefined();
	});

	it("fails only when every tile fails, carrying the first failure reason", () => {
		const failed1: AdapterResult = {
			raw: { error: "boom-1" },
			receipt: null,
			failure: { kind: "transport", message: "boom-1" },
			latencyMs: 100,
		};
		const failed2: AdapterResult = {
			raw: { error: "boom-2" },
			receipt: null,
			failure: { kind: "schema", message: "boom-2" },
			latencyMs: 150,
		};

		const merged = mergeTiledResults([failed1, failed2], convention);
		expect(merged.receipt).toBeNull();
		expect(merged.failure).toEqual({ kind: "transport", message: "boom-1" });
		expect(merged.latencyMs).toBe(250);
	});
});
