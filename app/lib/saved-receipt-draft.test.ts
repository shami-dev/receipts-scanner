import { describe, expect, it } from "vitest";
import { formatCurrency as eur } from "~/lib/format";
import {
	addItem,
	createReceiptDraft,
	removeItem,
	updateDepositInput,
	updateItemField,
	updateItemPriceInput,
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
			subcategoryName: "Milk & Cream",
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
			subcategoryName: "Fresh Beef, Pork & Lamb",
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

describe("describeDraftChanges", () => {
	const original = createReceiptDraft(savedReceiptToExtraction(saved));

	it("reports nothing for an untouched draft", () => {
		expect(describeDraftChanges(original, original)).toEqual([]);
	});

	it("restates a total and a subcategory change", () => {
		let draft = updateTotalPaidInput(original, "34.20");
		draft = updateItemField(draft, 1, "subcategory", "Fresh Poultry");
		expect(describeDraftChanges(original, draft)).toEqual([
			`Total ${eur(3170)} → ${eur(3420)}`,
			"Frango: Fresh Beef, Pork & Lamb → Fresh Poultry",
		]);
	});

	it("restates a deposit change with its sign", () => {
		const draft = updateDepositInput(original, "-0.10");
		expect(describeDraftChanges(original, draft)).toEqual([
			`Deposits none → −${eur(10)}`,
		]);
	});

	it("names both levels when the item moves to another category", () => {
		let draft = updateItemField(original, 1, "category", "PANTRY");
		expect(describeDraftChanges(original, draft)).toEqual([
			"Frango: Fresh Beef, Pork & Lamb (Meat & Fish) → Pantry",
		]);
		draft = updateItemField(draft, 1, "subcategory", "Cans & Jars");
		expect(describeDraftChanges(original, draft)).toEqual([
			"Frango: Fresh Beef, Pork & Lamb (Meat & Fish) → Cans & Jars (Pantry)",
		]);
	});

	it("restates a size that was typed, corrected or cleared", () => {
		const typed = updateItemField(original, 0, "packSize", "1 l");
		expect(describeDraftChanges(original, typed)).toEqual([
			"Leite: size none → 1 l",
		]);
		const named = updateItemField(original, 0, "rawName", "Leite 1L");
		const cleared = updateItemField(named, 0, "packSize", "");
		expect(describeDraftChanges(named, cleared)).toEqual([
			"Leite 1L: size 1 l → none",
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
