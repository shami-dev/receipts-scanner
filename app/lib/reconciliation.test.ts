import { describe, expect, it } from "vitest";
import {
	isMeasuredUnit,
	isValidGtinChecksum,
	type ReconciliationLine,
	type ReconciliationReceipt,
	reconcileReceipt,
	weighedLineTolerance,
} from "~/lib/reconciliation";

// A real, well-known test EAN-13 (checksum 8 for data "123456789012").
const VALID_EAN_13 = "1234567890128";

function line(overrides: Partial<ReconciliationLine> = {}): ReconciliationLine {
	return {
		grossPriceCents: 100,
		discountCents: 0,
		totalPriceCents: 100,
		...overrides,
	};
}

function receipt(
	overrides: Partial<ReconciliationReceipt> = {},
): ReconciliationReceipt {
	return {
		totalPaidCents: 100,
		items: [line()],
		...overrides,
	};
}

describe("reconcileReceipt: global total oracle", () => {
	it("passes when line totals exactly match totalPaidCents", () => {
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 300,
				items: [line({ totalPriceCents: 200 }), line({ totalPriceCents: 100 })],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("fails when line totals don't match, and no weighed lines excuse the gap", () => {
		const result = reconcileReceipt(
			receipt({ totalPaidCents: 105, items: [line({ totalPriceCents: 100 })] }),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toEqual([
			expect.objectContaining({ oracle: "total" }),
		]);
	});

	it("nets an unattributable basket discount off the line sum before comparing", () => {
		// The "Freebie" shape: totalPaidCents = Sum(lines) - basketDiscountCents.
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 200,
				basketDiscountCents: 120,
				items: [line({ totalPriceCents: 200 }), line({ totalPriceCents: 120 })],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("allows up to half a cent of rounding drift per weighed line", () => {
		const weighed = [
			line({ unit: "kg", totalPriceCents: 91 }),
			line({ unit: "kg", totalPriceCents: 118 }),
		];
		// Unrounded per-line math would sum to 210, but each line was already
		// rounded to the cent, landing the printed total 1 cent higher.
		const result = reconcileReceipt(
			receipt({ totalPaidCents: 210, items: weighed }),
		);
		expect(result.ok).toBe(true);
	});

	it("still fails a gap bigger than the weighed-line tolerance allows", () => {
		const weighed = [line({ unit: "kg", totalPriceCents: 91 })];
		const result = reconcileReceipt(
			receipt({ totalPaidCents: 195, items: weighed }),
		);
		expect(result.ok).toBe(false);
	});
});

describe("weighedLineTolerance", () => {
	it("grows by half a cent, rounded up, per weighed line", () => {
		expect(weighedLineTolerance([])).toBe(0);
		expect(weighedLineTolerance([line({ unit: "kg" })])).toBe(1);
		expect(
			weighedLineTolerance([line({ unit: "kg" }), line({ unit: "kg" })]),
		).toBe(1);
		expect(
			weighedLineTolerance([
				line({ unit: "kg" }),
				line({ unit: "kg" }),
				line({ unit: "kg" }),
			]),
		).toBe(2);
	});

	it("ignores pieces-priced lines", () => {
		expect(weighedLineTolerance([line({ unit: "pieces" }), line()])).toBe(0);
	});

	it("gives a line sold by the litre the same half cent", () => {
		expect(
			weighedLineTolerance([line({ unit: "l" }), line({ unit: "kg" })]),
		).toBe(1);
		expect(
			weighedLineTolerance([
				line({ unit: "l" }),
				line({ unit: "l" }),
				line({ unit: "kg" }),
			]),
		).toBe(2);
	});
});

describe("isMeasuredUnit", () => {
	it("is true for a weight or a volume, false for a count", () => {
		expect(isMeasuredUnit("kg")).toBe(true);
		expect(isMeasuredUnit("l")).toBe(true);
		expect(isMeasuredUnit("pieces")).toBe(false);
	});
});

describe("reconcileReceipt: per-VAT-class oracle", () => {
	it("passes when every line's gross minus discount equals its total", () => {
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 180,
				items: [
					line({
						taxClass: "A",
						grossPriceCents: 100,
						discountCents: 20,
						totalPriceCents: 80,
					}),
					line({
						taxClass: "B",
						grossPriceCents: 100,
						discountCents: 0,
						totalPriceCents: 100,
					}),
				],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("catches a line whose gross/discount breakdown is wrong even if the receipt-wide total still balances", () => {
		// The global oracle only sees net totalPriceCents, so a line that's
		// wrong on gross/discount but right on the bottom line slips past it.
		const items = [
			line({
				taxClass: "A",
				grossPriceCents: 90,
				discountCents: 20,
				totalPriceCents: 80,
			}),
			line({
				taxClass: "B",
				grossPriceCents: 100,
				discountCents: 0,
				totalPriceCents: 100,
			}),
		];
		const result = reconcileReceipt(receipt({ totalPaidCents: 180, items }));
		expect(result.ok).toBe(false);
		expect(result.failures).toEqual([
			expect.objectContaining({
				oracle: "vat-class",
				message: expect.stringContaining("A"),
			}),
		]);
	});

	it("skips lines with no tax class rather than flagging them", () => {
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 100,
				items: [
					line({ grossPriceCents: 50, discountCents: 0, totalPriceCents: 100 }),
				],
			}),
		);
		expect(result.failures.some((f) => f.oracle === "vat-class")).toBe(false);
	});
});

describe("reconcileReceipt: savings oracle", () => {
	it("passes when line discounts sum to a printed binding savings total", () => {
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 180,
				totalSavingsCents: 20,
				items: [line({ discountCents: 20, totalPriceCents: 180 })],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("fails when line discounts don't add up to the printed savings total", () => {
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 180,
				totalSavingsCents: 30,
				items: [line({ discountCents: 20, totalPriceCents: 180 })],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toEqual([
			expect.objectContaining({ oracle: "savings" }),
		]);
	});

	it("never checks a merely reported savings figure against line discounts", () => {
		// Continente shape: the "poupança" documents a shelf-tag promotion
		// already priced into the line, so no line carries a matching discount.
		const result = reconcileReceipt(
			receipt({
				totalPaidCents: 100,
				reportedSavingsCents: 50,
				items: [line({ discountCents: 0, totalPriceCents: 100 })],
			}),
		);
		expect(result.ok).toBe(true);
	});
});

describe("isValidGtinChecksum / reconcileReceipt: EAN oracle", () => {
	it("validates a correct EAN-13 check digit", () => {
		expect(isValidGtinChecksum(VALID_EAN_13)).toBe(true);
	});

	it("rejects a tampered check digit", () => {
		expect(isValidGtinChecksum("1234567890129")).toBe(false);
	});

	it("passes a receipt whose EAN checksum validates", () => {
		const result = reconcileReceipt(
			receipt({ items: [line({ ean: VALID_EAN_13 })] }),
		);
		expect(result.ok).toBe(true);
	});

	it("fails a receipt carrying an EAN with a bad check digit", () => {
		const result = reconcileReceipt(
			receipt({ items: [line({ ean: "1234567890129" })] }),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toEqual([
			expect.objectContaining({ oracle: "ean" }),
		]);
	});

	it("skips a code whose length isn't a real GTIN length, e.g. an in-store PLU", () => {
		// Some stores print a 7-digit internal weighed-item code in the same
		// field as a real EAN; it must not be checksummed as if it were one.
		expect(isValidGtinChecksum("1234567")).toBe(false);
		const result = reconcileReceipt(
			receipt({ items: [line({ ean: "1234567" })] }),
		);
		expect(result.ok).toBe(true);
	});
});

describe("reconcileReceipt: multiple oracles at once", () => {
	it("merges failures from every failing oracle", () => {
		const result = reconcileReceipt({
			totalPaidCents: 999,
			totalSavingsCents: 5,
			items: [
				line({
					taxClass: "A",
					grossPriceCents: 100,
					discountCents: 0,
					totalPriceCents: 90,
				}),
				line({ ean: "1234567890129" }),
			],
		});
		expect(result.ok).toBe(false);
		const oracles = result.failures.map((f) => f.oracle).sort();
		expect(oracles).toEqual(["ean", "savings", "total", "vat-class"]);
	});
});
