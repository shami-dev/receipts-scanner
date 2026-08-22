import { describe, expect, it } from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	addItem,
	commitItemPrice,
	commitTotalPaid,
	createReceiptDraft,
	fromDateInputValue,
	inputToCents,
	moveItem,
	type ReceiptDraft,
	removeItem,
	toDateInputValue,
	toExtractedReceipt,
	updateItemField,
	updateItemPriceInput,
	updateStore,
	updateTotalPaidInput,
	validateDraft,
} from "~/lib/receipt-draft";

function makeExtracted(): ExtractedReceipt {
	return {
		store: { name: "Rewe", address: "Hauptstr. 1" },
		receipt: {
			transactionDate: "2026-03-15T12:00:00.000Z",
			totalPaidCents: 1250,
			currency: "EUR",
			items: [
				{
					rawName: "Milk",
					category: "DAIRY",
					subcategory: "Milk",
					productType: "milk",
					quantity: 2,
					unitPriceCents: 199,
					totalPriceCents: 398,
				},
				{
					rawName: "Bread",
					category: "BAKERY",
					subcategory: "Bread",
					productType: "bread",
					quantity: 1,
					unitPriceCents: 852,
					totalPriceCents: 852,
				},
			],
		},
	};
}

function names(draft: ReceiptDraft): string[] {
	return draft.items.map((entry) => entry.item.rawName);
}

describe("createReceiptDraft", () => {
	it("gives every item a distinct id and pre-formatted price inputs", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(draft.items.map((entry) => entry.id)).toEqual([0, 1]);
		expect(draft.items[0]).toMatchObject({
			unitInput: "1.99",
			totalInput: "3.98",
		});
		expect(draft.totalPaidInput).toBe("12.50");
	});

	it("round-trips back to the extraction shape unchanged", () => {
		const extracted = makeExtracted();
		expect(toExtractedReceipt(createReceiptDraft(extracted))).toEqual(
			extracted,
		);
	});
});

describe("money conversion", () => {
	it("treats unparseable text as zero rather than NaN", () => {
		expect(inputToCents("")).toBe(0);
		expect(inputToCents("abc")).toBe(0);
	});

	it("rounds to the nearest cent", () => {
		expect(inputToCents("0.1")).toBe(10);
		expect(inputToCents("12.344")).toBe(1234);
		expect(inputToCents("12.346")).toBe(1235);
	});

	it("resolves a float-representable half cent downwards", () => {
		// 1.005 * 100 is 100.49999999999999, so Math.round gives 100. The price
		// inputs step by 0.01, so a half cent only arrives by hand.
		expect(inputToCents("1.005")).toBe(100);
	});
});

describe("date conversion", () => {
	it("shows only the date part and writes back at noon UTC", () => {
		expect(toDateInputValue("2026-03-15T12:00:00.000Z")).toBe("2026-03-15");
		expect(fromDateInputValue("2026-03-15")).toBe("2026-03-15T12:00:00.000Z");
		expect(fromDateInputValue("")).toBe("");
	});
});

describe("updateStore", () => {
	it("stores a cleared address as null, not an empty string", () => {
		const draft = updateStore(
			createReceiptDraft(makeExtracted()),
			"address",
			"",
		);
		expect(draft.store.address).toBeNull();
	});
});

describe("price inputs", () => {
	it("keeps partial text while tracking the parsed cents", () => {
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			0,
			"unit",
			"2.",
		);
		expect(draft.items[0].unitInput).toBe("2.");
		expect(draft.items[0].item.unitPriceCents).toBe(200);
	});

	it("normalises to two decimals on commit", () => {
		let draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			1,
			"total",
			"7.5",
		);
		draft = commitItemPrice(draft, 1, "total");
		expect(draft.items[1].totalInput).toBe("7.50");
		expect(draft.items[1].item.totalPriceCents).toBe(750);
	});

	it("commits an emptied total field to zero", () => {
		const draft = commitTotalPaid(
			updateTotalPaidInput(createReceiptDraft(makeExtracted()), ""),
		);
		expect(draft.totalPaidInput).toBe("0.00");
		expect(draft.totalPaidCents).toBe(0);
	});

	it("leaves the other rows untouched", () => {
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			0,
			"unit",
			"9.99",
		);
		expect(draft.items[1].unitInput).toBe("8.52");
	});
});

describe("updateItemField", () => {
	it("edits by id, not by position", () => {
		const draft = updateItemField(
			createReceiptDraft(makeExtracted()),
			1,
			"rawName",
			"Rye bread",
		);
		expect(names(draft)).toEqual(["Milk", "Rye bread"]);
	});
});

describe("addItem / removeItem", () => {
	it("never reuses an id, so a new row cannot inherit a removed row's state", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(draft, 1);
		draft = addItem(draft);
		expect(draft.items.map((entry) => entry.id)).toEqual([0, 2]);
	});

	it("starts a new row empty and zeroed", () => {
		const draft = addItem(createReceiptDraft(makeExtracted()));
		expect(draft.items[2]).toMatchObject({
			unitInput: "0.00",
			totalInput: "0.00",
			item: { rawName: "", quantity: 1, unitPriceCents: 0 },
		});
	});
});

describe("moveItem", () => {
	it("reorders the rows and carries each row's id and inputs with it", () => {
		const draft = moveItem(createReceiptDraft(makeExtracted()), 0, 1);
		expect(names(draft)).toEqual(["Bread", "Milk"]);
		expect(draft.items.map((entry) => entry.id)).toEqual([1, 0]);
		expect(draft.items[0].unitInput).toBe("8.52");
	});

	it("is a no-op when the row is dropped on itself", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(moveItem(draft, 1, 1)).toBe(draft);
	});

	it("keeps a reorder out of the saved payload's item order only", () => {
		const draft = moveItem(createReceiptDraft(makeExtracted()), 1, 0);
		const items = toExtractedReceipt(draft).receipt.items;
		expect(items.map((item) => item.rawName)).toEqual(["Bread", "Milk"]);
	});
});

describe("validateDraft", () => {
	it("accepts a draft straight from a successful extraction", () => {
		expect(validateDraft(createReceiptDraft(makeExtracted()))).toBeNull();
	});

	it("rejects a blank store name", () => {
		const draft = updateStore(
			createReceiptDraft(makeExtracted()),
			"name",
			"  ",
		);
		expect(validateDraft(draft)).toBe("Store name is required.");
	});

	it("rejects a receipt with no items", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(removeItem(draft, 0), 1);
		expect(validateDraft(draft)).toBe("At least one item is required.");
	});
});
