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
import { toNetLine } from "~/lib/receipt-net-price";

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
					unit: "pieces",
					unitPriceCents: 199,
					grossPriceCents: 398,
					discountCents: 0,
					totalPriceCents: 398,
					taxClass: "A",
					taxRatePercent: 6,
				},
				{
					// Discounted: the receipt printed 9.00 and took 48c off, so the
					// gross price and the net total deliberately disagree.
					rawName: "Bread",
					category: "BAKERY",
					subcategory: "Bread",
					productType: "bread",
					quantity: 1,
					unit: "pieces",
					unitPriceCents: 900,
					grossPriceCents: 900,
					discountCents: 48,
					totalPriceCents: 852,
					taxClass: "B",
					taxRatePercent: 23,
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
		expect(draft.items[1].unitInput).toBe("9.00");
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
		expect(draft.items[0].unitInput).toBe("9.00");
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

describe("editing a discounted line", () => {
	/** `grossPriceCents - discountCents === totalPriceCents` is the line's own
	 * arithmetic, and `persistExtractedReceipts` reduces it to a net pair. An
	 * edit that left the gross behind would hand it a line that no longer adds
	 * up. */
	function bread(draft: ReceiptDraft) {
		const entry = draft.items.find((e) => e.item.rawName === "Bread");
		if (!entry) throw new Error("fixture lost its discounted row");
		return entry.item;
	}

	it("moves the gross price with the total, keeping the printed discount", () => {
		const draft = commitItemPrice(
			updateItemPriceInput(
				createReceiptDraft(makeExtracted()),
				1,
				"total",
				"7.52",
			),
			1,
			"total",
		);
		const item = bread(draft);
		expect(item.totalPriceCents).toBe(752);
		expect(item.discountCents).toBe(48);
		expect(item.grossPriceCents).toBe(800);
		expect(item.grossPriceCents - item.discountCents).toBe(
			item.totalPriceCents,
		);
	});

	it("takes a typed unit price as the net one so the edit survives to the DB", () => {
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			1,
			"unit",
			"9.50",
		);
		const item = bread(draft);
		expect(item.unitPriceCents).toBe(950);
		// The model's decomposition no longer describes a line a human retyped.
		expect(item.discountCents).toBe(0);
		expect(item.grossPriceCents).toBe(852);
		expect(item.totalPriceCents).toBe(852);
		// ...and that is what makes toNetLine keep it rather than re-derive it.
		expect(toNetLine(item).unitPriceCents).toBe(950);
	});

	it("leaves an undiscounted line's other money untouched", () => {
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			0,
			"unit",
			"2.09",
		);
		const item = draft.items[0].item;
		expect(item.unitPriceCents).toBe(209);
		expect(item.discountCents).toBe(0);
		expect(item.grossPriceCents).toBe(398);
		expect(item.totalPriceCents).toBe(398);
	});

	it("gives a row the user added an internally consistent zero", () => {
		const draft = addItem(createReceiptDraft(makeExtracted()));
		const { item } = draft.items[draft.items.length - 1];
		expect(item.grossPriceCents - item.discountCents).toBe(
			item.totalPriceCents,
		);
		expect(item.unit).toBe("pieces");
	});
});
