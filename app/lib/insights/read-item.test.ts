import { describe, expect, it } from "vitest";
import { readItem, type SavedLine } from "./read-item";

const line = (rest: Partial<SavedLine>): SavedLine => ({
	rawName: "BANANAS",
	productName: "Bananas",
	subcategoryId: "PRODUCE:fresh-fruit",
	isFood: true,
	unit: "pieces",
	quantity: 1,
	quantityPrinted: null,
	packSize: null,
	unitPriceCents: 200,
	totalPriceCents: 200,
	grossPriceCents: 200,
	discountCents: null,
	...rest,
});

describe("readItem", () => {
	it("multiplies packs by the size in the printed name", () => {
		expect(
			readItem(line({ rawName: "MILK 1L", quantity: 6, quantityPrinted: 6 })),
		).toMatchObject({
			packs: 6,
			amount: { unit: "ml", value: 6000 },
			isLoose: false,
		});
	});

	it("takes a typed size when the name has none", () => {
		expect(readItem(line({ packSize: "250 g" })).amount).toEqual({
			unit: "g",
			value: 250,
		});
	});

	it("reads what was weighed at the till", () => {
		expect(
			readItem(line({ unit: "kg", quantity: 1.234, quantityPrinted: 1.234 })),
		).toMatchObject({
			packs: 1,
			amount: { unit: "g", value: 1234 },
			isLoose: true,
			isUnweighed: false,
		});
	});

	it("takes a size that can't be for none at all", () => {
		const misread = [
			{ rawName: "WATER 50L", totalPriceCents: 23, grossPriceCents: 23 },
			{ rawName: "OLIVE OIL 75L", grossPriceCents: 899 },
			{ rawName: "WATER", packSize: "50 l", grossPriceCents: 23 },
			{ unit: "kg" as const, quantity: 514, quantityPrinted: 514 },
		];
		for (const rest of misread) {
			expect(readItem(line(rest)).amount).toBeNull();
		}
	});

	it("keeps large and cheap ones, and what a bin bag holds", () => {
		const litres = (rest: Partial<SavedLine>) =>
			(readItem(line(rest)).amount?.value ?? 0) / 1000;
		expect(litres({ rawName: "WATER 6X1.5L", grossPriceCents: 99 })).toBe(9);
		expect(
			litres({ rawName: "MILK 1L", quantity: 30, grossPriceCents: 2700 }),
		).toBe(30);
		// The price is after a discount, and the shelf's was an ordinary one.
		expect(
			litres({ rawName: "WATER 5L", totalPriceCents: 1, grossPriceCents: 99 }),
		).toBe(5);
		expect(
			litres({ rawName: "BIN BAGS 50L", isFood: false, grossPriceCents: 99 }),
		).toBe(50);
	});

	it("doesn't take exactly 1 kg for a weight", () => {
		expect(
			readItem(line({ unit: "kg", quantity: 1, quantityPrinted: 1 })),
		).toMatchObject({ amount: null, isUnweighed: true });
	});

	it("knows no size on a line without one, and marks an offer", () => {
		expect(readItem(line({ discountCents: 50 }))).toMatchObject({
			amount: null,
			isOffer: true,
		});
	});
});
