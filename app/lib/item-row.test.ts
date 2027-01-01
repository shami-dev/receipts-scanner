import { describe, expect, it } from "vitest";
import { itemRow } from "~/lib/item-row";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	addItem,
	createReceiptDraft,
	updateItemPriceInput,
} from "~/lib/receipt-draft";

const ITEM: ExtractedReceiptItem = {
	rawName: "KEFIR 500ML",
	category: "DAIRY",
	subcategory: "Yogurt",
	productType: "Kefir",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 179,
	grossPriceCents: 179,
	discountCents: 0,
	totalPriceCents: 179,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
};

const draftOf = (overrides: Partial<ExtractedReceiptItem> = {}) =>
	createReceiptDraft({
		store: { name: "Larkmoor Market", address: null },
		receipt: {
			transactionDate: "2026-12-20",
			totalPaidCents: 179,
			currency: "EUR",
			items: [{ ...ITEM, ...overrides }],
		},
	});

const rowOf = (overrides: Partial<ExtractedReceiptItem> = {}) =>
	itemRow(draftOf(overrides).items[0]);

describe("itemRow", () => {
	it("says a name once that is printed, or filed, in the same words", () => {
		expect(rowOf({ rawName: "KEFIR" })).toMatchObject({
			name: "Kefir",
			printedName: "",
		});
		expect(
			rowOf({ productType: "Yogurt", rawName: "NATURAL YOGURT" }),
		).toMatchObject({ printedName: "NATURAL YOGURT", place: "" });
	});

	it("says one of something in a name and a price", () => {
		expect(rowOf()).toEqual({
			name: "Kefir",
			printedName: "KEFIR 500ML",
			place: "Yogurt",
			path: "Dairy & Eggs → Yogurt",
			price: "1.79",
			detail: "",
			needs: null,
			isFood: true,
		});
	});

	it.each([
		[
			"several",
			{ quantity: 2, grossPriceCents: 358, totalPriceCents: 358 },
			"2 × 1.79",
		],
		// 3 for 5.00 has no price each that comes back to it.
		[
			"several at no exact price each",
			{
				quantity: 3,
				unitPriceCents: 167,
				grossPriceCents: 500,
				totalPriceCents: 500,
			},
			"3 pieces",
		],
		["a small weight", { unit: "kg", quantity: 0.6125 }, "613 g"],
		["a weight", { unit: "kg", quantity: 1.25 }, "1.25 kg"],
		["a volume", { unit: "l", quantity: 0.5 }, "500 ml"],
		[
			"a discount",
			{ grossPriceCents: 219, unitPriceCents: 219, discountCents: 40 },
			"0.40 off",
		],
	] as const)("explains the price of %s", (_, overrides, detail) => {
		expect(rowOf(overrides).detail).toBe(detail);
	});

	it("calls something given away free, not 0.00", () => {
		expect(rowOf({ discountCents: 179, totalPriceCents: 0 })).toMatchObject({
			price: "Free",
		});
		expect(
			rowOf({ grossPriceCents: 0, unitPriceCents: 0, totalPriceCents: 0 }),
		).toMatchObject({ price: "0.00" });
	});

	it("falls back on the printed name, and says what an item lacks", () => {
		expect(
			rowOf({ productType: undefined, scanPick: { productId: null } }),
		).toMatchObject({ name: "KEFIR 500ML", needs: "Needs a product" });
	});

	it("shows one added by hand as new, and not as printed", () => {
		const added = addItem(draftOf());
		expect(itemRow(added.items[1])).toMatchObject({
			name: "New item",
			printedName: "",
			place: "",
			price: "–",
			needs: "Needs a product and a price",
		});
		const priced = updateItemPriceInput(
			added,
			added.items[1].id,
			"total",
			"3.5",
		);
		expect(itemRow(priced.items[1]).price).toBe("3.50");
	});
});
