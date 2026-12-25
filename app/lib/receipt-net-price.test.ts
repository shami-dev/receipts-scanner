import { describe, expect, it } from "vitest";
import { toNetLine } from "~/lib/receipt-net-price";

/** A plain undiscounted line: two of a thing at 1.99. */
function line(overrides: Partial<Parameters<typeof toNetLine>[0]> = {}) {
	return {
		quantity: 2,
		unitPriceCents: 199,
		discountCents: 0,
		totalPriceCents: 398,
		...overrides,
	};
}

describe("toNetLine", () => {
	it("passes an undiscounted line through untouched", () => {
		expect(toNetLine(line())).toEqual({
			quantity: 2,
			unitPriceCents: 199,
			totalPriceCents: 398,
		});
	});

	it("derives the unit price from the net total once a discount applies", () => {
		// Printed 1.99 each, 40c off the line: 3.58 paid for two, so 1.79 each.
		const net = toNetLine(line({ discountCents: 40, totalPriceCents: 358 }));
		expect(net.unitPriceCents).toBe(179);
		expect(net.totalPriceCents).toBe(358);
	});

	it("never stores the pre-discount price the receipt printed", () => {
		const net = toNetLine(
			line({
				quantity: 1,
				unitPriceCents: 189,
				discountCents: 28,
				totalPriceCents: 161,
			}),
		);
		expect(net.unitPriceCents).toBe(161);
	});

	it("treats an unprinted quantity as one", () => {
		const net = toNetLine(
			line({ quantity: null, unitPriceCents: null, totalPriceCents: 250 }),
		);
		expect(net).toEqual({
			quantity: 1,
			unitPriceCents: 250,
			totalPriceCents: 250,
		});
	});

	it("falls back to the total when there is no printed unit price to keep", () => {
		const net = toNetLine(
			line({ quantity: 3, unitPriceCents: null, totalPriceCents: 100 }),
		);
		expect(net.unitPriceCents).toBe(33);
	});

	it("doesn't store a zero unit price on a line that cost something", () => {
		const net = toNetLine(
			line({ quantity: 1, unitPriceCents: 0, totalPriceCents: 240 }),
		);
		expect(net.unitPriceCents).toBe(240);
	});

	it("keeps a zero unit price on a line that was free", () => {
		const net = toNetLine(line({ unitPriceCents: 0, totalPriceCents: 0 }));
		expect(net.unitPriceCents).toBe(0);
	});

	it("rounds a weighed line to the cent", () => {
		// 0.436 kg at 10.99/kg → 4.79 paid.
		const net = toNetLine(
			line({ quantity: 0.436, unitPriceCents: 1099, totalPriceCents: 479 }),
		);
		expect(net.quantity).toBe(0.436);
		expect(net.unitPriceCents).toBe(1099);
	});

	it("does not divide by a zero quantity", () => {
		const net = toNetLine(
			line({ quantity: 0, unitPriceCents: null, totalPriceCents: 120 }),
		);
		expect(net.quantity).toBe(0);
		expect(net.unitPriceCents).toBe(120);
		expect(Number.isFinite(net.unitPriceCents)).toBe(true);
	});
});

describe("toNetLine on a row from before the shape changed", () => {
	/**
	 * A `pending_receipts` row written by an earlier deploy is still waiting, with
	 * no discount decomposition on its lines. It must not send those lines
	 * down the derive branch, and must never produce a NaN.
	 */
	it("treats a missing discount as none", () => {
		expect(
			toNetLine({ quantity: 2, unitPriceCents: 199, totalPriceCents: 398 }),
		).toEqual({
			quantity: 2,
			unitPriceCents: 199,
			totalPriceCents: 398,
		});
	});
});
