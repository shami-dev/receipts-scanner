import { describe, expect, it } from "vitest";
import { formatCurrency as eur } from "~/lib/format";
import {
	addItem,
	createReceiptDraft,
	removeItem,
	setItemPlace,
	setItemProduct,
	updateDepositInput,
	updateItemField,
	updateItemPackSizeInput,
	updateItemPriceInput,
	updateItemQuantityInput,
	updateTotalPaidInput,
} from "~/lib/receipt-draft";
import type { ReceiptDetail } from "~/lib/receipts.server";
import {
	describeDraftChanges,
	savedReceiptToExtraction,
} from "~/lib/saved-receipt-draft";

const saved: ReceiptDetail = {
	id: "r1",
	storeName: "Lidl",
	storeAddress: null,
	transactionDate: new Date("2026-09-13T12:00:00.000Z"),
	totalPaidCents: 3170,
	depositCents: 0,
	currency: "EUR",
	sourcePublicId: null,
	sourceFilename: null,
	sourceContentType: null,
	items: [
		{
			id: "i1",
			rawName: "Leite",
			categoryId: "DAIRY",
			subcategoryId: "sub-1",
			subcategoryName: "Milk & Cream",
			productTypeId: "pt-1",
			productTypeName: "Semi-skimmed milk",
			quantity: 2,
			unitPriceCents: 89,
			totalPriceCents: 178,
			pantryRelevant: true,
			grossPriceCents: 198,
			discountCents: 20,
			taxClass: "A",
			taxRatePercent: 6,
			originalUnitPriceCents: null,
			loyaltyDiscountCents: null,
			discountPercent: null,
			unit: null,
			quantityPrinted: null,
			packSize: null,
		},
		{
			id: "i2",
			rawName: "Frango",
			categoryId: "MEAT_SEAFOOD",
			subcategoryId: "sub-1",
			subcategoryName: "Fresh Beef, Pork & Lamb",
			productTypeId: "pt-1",
			productTypeName: "Chicken",
			quantity: 1.42,
			unitPriceCents: 399,
			totalPriceCents: 566,
			pantryRelevant: true,
			grossPriceCents: null,
			discountCents: null,
			taxClass: null,
			taxRatePercent: null,
			originalUnitPriceCents: null,
			loyaltyDiscountCents: null,
			discountPercent: null,
			unit: null,
			quantityPrinted: null,
			packSize: null,
		},
	],
};

describe("savedReceiptToExtraction", () => {
	it("hands back the stored breakdown, and infers the unit", () => {
		const { receipt } = savedReceiptToExtraction(saved);
		expect(receipt.items[0]).toMatchObject({
			unit: "pieces",
			grossPriceCents: 198,
			discountCents: 20,
			totalPriceCents: 178,
			taxClass: "A",
			taxRatePercent: 6,
		});
		expect(receipt.items[1].unit).toBe("kg");
	});

	it("hands back the stored unit and printed quantity instead of guessing, when the row has them", () => {
		const withPrintedUnit = {
			...saved,
			items: [{ ...saved.items[0], unit: "kg" as const, quantityPrinted: 0.8 }],
		};
		const { receipt } = savedReceiptToExtraction(withPrintedUnit);
		expect(receipt.items[0]).toMatchObject({ unit: "kg", quantity: 0.8 });
	});

	it("doesn't take the total of an unweighed line for a price per kg", () => {
		const unweighed = { ...saved.items[1], unit: "kg" as const, quantity: 1 };
		const read = (unitPriceCents: number) =>
			savedReceiptToExtraction({
				...saved,
				items: [{ ...unweighed, unitPriceCents }],
			}).receipt.items[0];
		expect(read(566)).toMatchObject({ quantity: null, unitPriceCents: null });
		expect(read(399).unitPriceCents).toBe(399);
	});

	it("falls back to no discount and unknown tax for a line saved before the breakdown columns existed", () => {
		const { receipt } = savedReceiptToExtraction(saved);
		expect(receipt.items[1]).toMatchObject({
			grossPriceCents: 566,
			discountCents: 0,
			totalPriceCents: 566,
			taxClass: "?",
			taxRatePercent: 0,
		});
	});

	it("falls back to OTHER for a category outside the vocabulary", () => {
		const legacy = {
			...saved,
			items: [{ ...saved.items[0], categoryId: "Fruits" }],
		};
		expect(savedReceiptToExtraction(legacy).receipt.items[0].category).toBe(
			"OTHER",
		);
	});

	it("hands back the stored deposits", () => {
		expect(
			savedReceiptToExtraction({ ...saved, depositCents: -10 }).receipt
				.depositCents,
		).toBe(-10);
	});
});

const POULTRY = {
	category: "MEAT_SEAFOOD",
	subcategory: "Fresh Poultry",
} as const;

describe("a saved receipt with a discount on the whole of it", () => {
	const itemsCents = saved.items.reduce((sum, i) => sum + i.totalPriceCents, 0);
	const discountOf = (paidLess: number, depositCents = 0) =>
		savedReceiptToExtraction({
			...saved,
			depositCents,
			totalPaidCents: itemsCents + depositCents - paidLess,
		}).receipt.basketDiscountCents;

	it("has it again, from what was paid", () => {
		expect(discountOf(106)).toBe(106);
		expect(discountOf(106, 10)).toBe(106);
	});

	it("has none for the rounding of a weighed item, or when more was paid", () => {
		expect(discountOf(0, 10)).toBeUndefined();
		expect(discountOf(1)).toBeUndefined();
		expect(discountOf(-106)).toBeUndefined();
	});
});

describe("describeDraftChanges", () => {
	const original = createReceiptDraft(savedReceiptToExtraction(saved));

	it("reports nothing for an untouched draft", () => {
		expect(describeDraftChanges(original, original)).toEqual([]);
	});

	it("restates a total and a subcategory change", () => {
		let draft = updateTotalPaidInput(original, "34.20");
		draft = setItemPlace(draft, 1, POULTRY);
		expect(describeDraftChanges(original, draft)).toEqual([
			`Total ${eur(3170)} → ${eur(3420)}`,
			"Frango: Fresh Beef, Pork & Lamb → Fresh Poultry",
		]);
	});

	it("restates a deposit change with its sign", () => {
		const draft = updateDepositInput(original, "-0.10");
		expect(describeDraftChanges(original, draft)).toEqual([
			`Bottle deposits none → −${eur(10)}`,
		]);
	});

	it("names both levels when the item moves to another category", () => {
		const draft = setItemPlace(original, 1, {
			category: "PANTRY",
			subcategory: "Cans & Jars",
		});
		expect(describeDraftChanges(original, draft)).toEqual([
			"Frango: Fresh Beef, Pork & Lamb (Meat & Fish) → Cans & Jars (Pantry)",
		]);
	});

	it("restates another product as one change, whatever comes with it", () => {
		const product = {
			name: "Cleaning products",
			category: "OTHER",
			subcategory: "Not Food",
		} as const;
		const draft = setItemProduct(original, 1, product);
		expect(draft.items[1].item.pantryRelevant).toBe(false);
		const changes = describeDraftChanges(original, draft);
		expect(changes).toHaveLength(1);
		expect(changes[0]).toContain("→ Cleaning products");
	});

	it("says what becomes of other receipts beside the change they'd take", () => {
		let draft = setItemPlace(original, 1, POULTRY);
		draft = updateItemQuantityInput(draft, 1, "2");
		const notes = new Map([[1, "also in 3 other receipts"]]);
		const [filed, ...rest] = describeDraftChanges(original, draft, notes);
		expect(filed).toBe(
			"Frango: Fresh Beef, Pork & Lamb → Fresh Poultry (also in 3 other receipts)",
		);
		expect(rest.length).toBeGreaterThan(0);
		expect(rest.join()).not.toContain("other receipts");
	});

	it("restates a size that was typed, corrected or cleared", () => {
		const typed = updateItemPackSizeInput(original, 0, "1 l");
		expect(describeDraftChanges(original, typed)).toEqual([
			"Leite: size none → 1 l",
		]);
		const named = updateItemField(original, 0, "rawName", "Leite 1L");
		const cleared = updateItemPackSizeInput(named, 0, "");
		expect(describeDraftChanges(named, cleared)).toEqual([
			"Leite 1L: size 1 l → none",
		]);
	});

	it("restates a weight as the size it is shown as", () => {
		const heavier = updateItemPackSizeInput(original, 1, "1.5 kg");
		expect(describeDraftChanges(original, heavier)).toEqual([
			"Frango: size 1.42 kg → 1.5 kg",
		]);
		const unknown = updateItemPackSizeInput(original, 1, "");
		expect(describeDraftChanges(original, unknown)).toEqual([
			"Frango: size 1.42 kg → none",
		]);
	});

	it("restates a pack that turns out to be weighed", () => {
		const one = createReceiptDraft(
			savedReceiptToExtraction({
				...saved,
				items: [{ ...saved.items[0], rawName: "Peras 1 kg", quantity: 1 }],
			}),
		);
		const weighed = updateItemPackSizeInput(one, 0, "1.000 kg");
		expect(describeDraftChanges(one, weighed)).toEqual([
			"Peras 1 kg: sold by weight",
		]);
	});

	it("leaves a size that only follows the name to the name's own change", () => {
		const draft = updateItemField(original, 0, "rawName", "Leite 1L");
		expect(describeDraftChanges(original, draft)).toEqual(["Leite → Leite 1L"]);
	});

	it("matches lines by id, so a removal isn't read as renames", () => {
		const draft = removeItem(original, 0);
		expect(describeDraftChanges(original, draft)).toEqual(["Removed Leite"]);
	});

	it("reports added lines and line price changes", () => {
		let draft = updateItemPriceInput(original, 0, "total", "1.99");
		draft = addItem(draft);
		expect(describeDraftChanges(original, draft)).toEqual([
			`Leite: ${eur(178)} → ${eur(199)}`,
			"Added unnamed item",
		]);
	});
});
