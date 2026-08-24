/**
 * Fully synthetic receipts for the scorer's tests. Invented store, invented
 * item names, invented addresses: bench/corpus/ is gitignored and CI never
 * sees it, so every committed test fixture has to be made up — and these are
 * also what keeps a corpus string from ever reaching a committed file.
 *
 * They are shaped after the real corpus's awkward cases rather than after a
 * tidy receipt: a weighed line, a per-line discount with a matching printed
 * savings total, a non-product line, and two indistinct lines with the same
 * name at different prices.
 */

import type { CanonicalLine, CanonicalReceipt } from "../schema";
import type { GoldEntry } from "./receipt";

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

/** Three plain lines, nothing exotic. The control fixture. */
export function simpleReceipt(): CanonicalReceipt {
	return receipt([
		line({ rawName: "PRODUTO ALFA", grossPriceCents: 100 }),
		line({ rawName: "PRODUTO BETA", grossPriceCents: 200 }),
		line({ rawName: "PRODUTO GAMA", grossPriceCents: 300 }),
	]);
}

/**
 * A discounted line with a printed savings total that must reconcile, a
 * weighed (kg) line, an EAN-13 with a valid check digit, a store section,
 * and a non-`product` line kind.
 */
export function discountedReceipt(): CanonicalReceipt {
	const items = [
		line({
			rawName: "PRODUTO ALFA GRANDE",
			quantity: 2,
			unitPriceCents: 150,
			grossPriceCents: 300,
			discountCents: 50,
			ean: "4006381333931",
		}),
		line({
			rawName: "PRODUTO BETA A PESO",
			quantity: 0.5,
			unit: "kg",
			unitPriceCents: 400,
			grossPriceCents: 200,
			taxClass: "B",
			taxRatePercent: 6,
			storeSection: "SECCAO SINTETICA",
		}),
		line({
			rawName: "SERVICO GAMA",
			grossPriceCents: 100,
			lineKind: "service",
		}),
	];
	return receipt(items, { totalSavingsCents: 50 });
}

/**
 * Two lines with the same name at different prices — the corpus case where a
 * receipt prints only a category label, twice. Greedy name matching pairs
 * both gold lines to the first prediction; assignment does not.
 */
export function duplicateLinesReceipt(): CanonicalReceipt {
	return receipt([
		line({ rawName: "CATEGORIA OPACA", grossPriceCents: 199 }),
		line({ rawName: "CATEGORIA OPACA", grossPriceCents: 349 }),
		line({ rawName: "PRODUTO DELTA", grossPriceCents: 275 }),
	]);
}

/** Wraps a synthetic receipt as a gold entry so it can be fed to scoreReceipt. */
export function goldEntry(
	id: string,
	truth: CanonicalReceipt,
	strata: string[] = ["photo", "short"],
): GoldEntry {
	return { id, strata, truth };
}
