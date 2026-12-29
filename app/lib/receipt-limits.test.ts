import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	addItem,
	commitItemQuantity,
	commitTotalPaid,
	createReceiptDraft,
	type ReceiptDraft,
	toExtractedReceipt,
	updateBasketDiscountInput,
	updateDepositInput,
	updateItemPackSizeInput,
	updateItemPriceInput,
	updateItemQuantityInput,
	updateTotalPaidInput,
} from "~/lib/receipt-draft";
import { parseReceiptDraft } from "~/lib/receipt-draft-schema";
import { validateDraft } from "~/lib/receipt-draft-validation";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";

/** Numbers no receipt has, each of which used to break a page once typed or posted. */

const ITEM: ExtractedReceiptItem = {
	rawName: "PAO",
	category: "BAKERY",
	subcategory: "Bread & Rolls",
	productType: "bread",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 100,
	grossPriceCents: 100,
	discountCents: 0,
	totalPriceCents: 100,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
};

function extracted(
	receipt: Record<string, unknown> = {},
	item: Record<string, unknown> = {},
): ExtractedReceipt {
	return {
		store: { name: "Lidl", address: null },
		receipt: {
			transactionDate: "2026-12-01T12:00:00.000Z",
			totalPaidCents: 100,
			currency: "EUR",
			items: [{ ...ITEM, ...item }],
			...receipt,
		},
	};
}

const draft = () => createReceiptDraft(extracted());

/** Every number the draft holds, for "is all of this still money" checks. */
function numbersIn(value: ReceiptDraft): number[] {
	const { items, ...rest } = value;
	return [rest, ...items.map(({ item }) => item)].flatMap((part) =>
		Object.values(part).filter((v): v is number => typeof v === "number"),
	);
}

const TOO_LARGE = ["1e21", "1e400", "Infinity", "99999999999999999999"];

describe("typing an amount no receipt has", () => {
	it.each(TOO_LARGE)("refuses a total paid of %s", (value) => {
		const typed = commitTotalPaid(updateTotalPaidInput(draft(), value));
		expect(typed.totalPaidCents).toBe(1_000_000_000);
		expect(typed.totalPaidInput).toBe("10000000.00");
		expect(validateDraft(typed)).toBe("Enter a total paid under 10,000,000");
	});

	it.each(TOO_LARGE)("refuses an item price of %s", (value) => {
		for (const field of ["unit", "total"] as const) {
			const typed = updateItemPriceInput(draft(), 0, field, value);
			expect(numbersIn(typed).every(Number.isSafeInteger)).toBe(true);
			expect(validateDraft(typed)).toBe(
				"Check the quantity and price of item 1",
			);
		}
	});

	it("refuses a deposit and a receipt discount that large", () => {
		const large = "99999999999999999999";
		expect(validateDraft(updateDepositInput(draft(), large))).toBe(
			"Enter deposits under 10,000,000",
		);
		expect(validateDraft(updateBasketDiscountInput(draft(), large))).toBe(
			"Enter a receipt discount under 10,000,000",
		);
	});

	// Key by key, as a person types: a digit that goes too far must not leave a
	// shorter number behind that then saves.
	it.each([
		["2000000", "1000000"],
		["1e400", "1000000"],
		["0.0005", "0.0005"],
		["1e-300", "0.0001"],
	])("refuses a quantity of %s, shown as %s", (value, shown) => {
		let typed = draft();
		for (let end = 1; end <= value.length; end++) {
			typed = updateItemQuantityInput(typed, 0, value.slice(0, end));
		}
		typed = commitItemQuantity(typed, 0);
		expect(typed.items[0].quantityInput).toBe(shown);
		expect(numbersIn(typed).every(Number.isFinite)).toBe(true);
		expect(validateDraft(typed)).toBe("Check the quantity and price of item 1");
	});

	it("drops a misread amount the form has no field for", () => {
		const misread = createReceiptDraft(
			extracted({}, { originalUnitPriceCents: 5_601_234_567_890 }),
		);
		expect(validateDraft(misread)).toBeNull();
		expect(isWritableReceiptEdit(toExtractedReceipt(misread))).toBe(true);
	});

	it("refuses a weight that large, rather than reading it as a pack", () => {
		const weighed = createReceiptDraft(
			extracted({}, { unit: "kg", quantity: 0.5, unitPriceCents: 200 }),
		);
		const sized = updateItemPackSizeInput(weighed, 0, "5000000 kg");
		expect(sized.items[0].item.unit).toBe("kg");
		expect(validateDraft(sized)).toBe("Check the size of item 1");

		const priced = updateItemPriceInput(sized, 0, "unit", "1e21");
		expect(numbersIn(priced).every(Number.isSafeInteger)).toBe(true);
	});

	it("still takes a small weight and a large order", () => {
		for (const value of ["0.001", "1500"]) {
			const typed = updateItemQuantityInput(draft(), 0, value);
			expect(typed.items[0].item.quantity).toBe(Number(value));
			expect(validateDraft(typed)).toBeNull();
		}
	});

	it("lets the form save everything it calls valid", () => {
		expect(validateDraft(draft())).toBeNull();
		expect(isWritableReceiptEdit(toExtractedReceipt(draft()))).toBe(true);
		expect(validateDraft(addItem(draft()))).toBe(
			"Item 2 needs a product and a price",
		);
	});
});

describe("a posted save", () => {
	// SQLite stores 2^53, and reading it back throws: the receipt, the list and
	// the dashboard all failed until the row was gone.
	it.each([2 ** 53, 1e21, 1_000_000_000])("refuses %d cents", (cents) => {
		for (const edited of [
			extracted({ totalPaidCents: cents }),
			extracted({ depositCents: cents }),
			extracted({}, { unitPriceCents: cents }),
			extracted({}, { grossPriceCents: cents }),
			extracted({}, { discountCents: cents }),
			extracted({}, { totalPriceCents: cents }),
			extracted({}, { originalUnitPriceCents: cents }),
			extracted({}, { loyaltyDiscountCents: cents }),
		]) {
			expect(isWritableReceiptEdit(edited)).toBe(false);
		}
	});

	it.each([
		["a quantity too small to divide by", {}, { quantity: 1e-300 }],
		["a quantity too large", {}, { quantity: 1e300 }],
		["a unit that isn't one", {}, { unit: "x" }],
		["a tax class that isn't text", {}, { taxClass: {} }],
		["a tax rate that isn't a number", {}, { taxRatePercent: "6" }],
		["a date that isn't text", { transactionDate: 5 }, {}],
		["no date", { transactionDate: null }, {}],
		["no currency", { currency: undefined }, {}],
		["a currency that isn't a code", { currency: "€" }, {}],
	])("refuses %s", (_, receipt, item) => {
		expect(isWritableReceiptEdit(extracted(receipt, item))).toBe(false);
	});
});

describe("a parked draft", () => {
	it("isn't one when its currency can't be shown", () => {
		expect(parseReceiptDraft(draft())).not.toBeNull();
		expect(parseReceiptDraft({ ...draft(), currency: "€" })).toBeNull();
	});
});
