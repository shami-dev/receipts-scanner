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
