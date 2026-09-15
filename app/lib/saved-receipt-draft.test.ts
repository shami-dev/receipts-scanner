import { describe, expect, it } from "vitest";
import { formatCurrency as eur } from "~/lib/format";
import {
	addItem,
	createReceiptDraft,
	removeItem,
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
	currency: "EUR",
	sourcePublicId: null,
	sourceFilename: null,
	sourceContentType: null,
	items: [
		{
			id: "i1",
			rawName: "Leite",
			categoryId: "DAIRY",
			subcategoryName: "Milk",
			productTypeName: "Semi-skimmed milk",
			quantity: 2,
			unitPriceCents: 89,
			totalPriceCents: 178,
			pantryRelevant: true,
		},
		{
			id: "i2",
			rawName: "Frango",
			categoryId: "MEAT_SEAFOOD",
			subcategoryName: "Pork",
			productTypeName: "Chicken",
			quantity: 1.42,
			unitPriceCents: 399,
			totalPriceCents: 566,
			pantryRelevant: true,
		},
	],
};

describe("savedReceiptToExtraction", () => {
	it("maps the stored net pair back with no discount, and infers the unit", () => {
		const { receipt } = savedReceiptToExtraction(saved);
		expect(receipt.items[0]).toMatchObject({
			unit: "pieces",
			grossPriceCents: 178,
			discountCents: 0,
			totalPriceCents: 178,
		});
		expect(receipt.items[1].unit).toBe("kg");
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
});

describe("describeDraftChanges", () => {
	const original = createReceiptDraft(savedReceiptToExtraction(saved));

	it("reports nothing for an untouched draft", () => {
		expect(describeDraftChanges(original, original)).toEqual([]);
	});

	it("restates a total and a subcategory change", () => {
		let draft = updateTotalPaidInput(original, "34.20");
		draft = updateItemField(draft, 1, "subcategory", "Poultry");
		expect(describeDraftChanges(original, draft)).toEqual([
			`Total ${eur(3170)} → ${eur(3420)}`,
			"Frango: Pork → Poultry",
		]);
	});

	it("names the categories when only the category moved", () => {
		const draft = updateItemField(original, 1, "category", "PANTRY");
		expect(describeDraftChanges(original, draft)).toEqual([
			"Frango: Meat & Seafood → Pantry",
		]);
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
			"Added unnamed line",
		]);
	});
});
