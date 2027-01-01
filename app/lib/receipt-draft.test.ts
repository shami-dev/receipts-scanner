import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import { packSizeInput } from "~/lib/pack-size";
import {
	addItem,
	commitBasketDiscount,
	commitDeposit,
	commitItemPackSize,
	commitItemPrice,
	commitItemQuantity,
	commitTotalPaid,
	createReceiptDraft,
	draftMatchesExtraction,
	draftsMatch,
	fromDateInputValue,
	inputToCents,
	isPricedPerMeasure,
	type ReceiptDraft,
	removeItem,
	removeItemDiscount,
	resumeReceiptDraft,
	setItemPlace,
	setItemProduct,
	toDateInputValue,
	toExtractedReceipt,
	unitPriceToInput,
	updateBasketDiscountInput,
	updateDepositInput,
	updateItemField,
	updateItemPackSizeInput,
	updateItemPriceInput,
	updateItemQuantityInput,
	updateStore,
	updateTotalPaidInput,
	updateTransactionDate,
	withoutBlankItems,
} from "~/lib/receipt-draft";
import {
	describeUnfinished,
	firstProblem,
	isToCheck,
	listMissing,
	missingItemFields,
	validateDraft,
} from "~/lib/receipt-draft-validation";
import { toNetLine } from "~/lib/receipt-net-price";

const BANANAS = {
	name: "Bananas",
	category: "PRODUCE",
	subcategory: "Fresh Fruit",
} as const;

const BLACK_GARLIC = {
	name: "Black garlic",
	category: "PRODUCE",
	subcategory: "Fresh Vegetables",
} as const;

const NOT_FOOD = { category: "OTHER", subcategory: "Not Food" } as const;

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
					subcategory: "Milk & Cream",
					productType: "milk",
					quantity: 2,
					unit: "pieces",
					unitPriceCents: 199,
					grossPriceCents: 398,
					discountCents: 0,
					totalPriceCents: 398,
					taxClass: "A",
					taxRatePercent: 6,
					pantryRelevant: true,
				},
				{
					// Discounted: the receipt printed 9.00 and took 48c off, so the
					// gross price and the net total deliberately disagree.
					rawName: "Bread",
					category: "BAKERY",
					subcategory: "Bread & Rolls",
					productType: "bread",
					quantity: 1,
					unit: "pieces",
					unitPriceCents: 900,
					grossPriceCents: 900,
					discountCents: 48,
					totalPriceCents: 852,
					taxClass: "B",
					taxRatePercent: 23,
					pantryRelevant: true,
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

	it("round-trips back to the extraction shape unchanged, save for the store name's casing", () => {
		const extracted = makeExtracted();
		expect(toExtractedReceipt(createReceiptDraft(extracted))).toEqual({
			...extracted,
			store: { ...extracted.store, name: "REWE" },
		});
	});

	it("uppercases the store name from the scan", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(draft.store.name).toBe("REWE");
	});
});

describe("deposits", () => {
	const depositLine = (rawName: string, cents: number) => ({
		...makeExtracted().receipt.items[0],
		rawName,
		quantity: 1,
		unitPriceCents: cents,
		grossPriceCents: cents,
		totalPriceCents: cents,
		isDeposit: true as const,
	});

	it("leaves the Deposits field blank on a receipt with none", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(draft.depositCents).toBe(0);
		expect(draft.depositInput).toBe("");
		expect(toExtractedReceipt(draft).receipt).not.toHaveProperty(
			"depositCents",
		);
	});

	it("folds deposit lines a pending row still carries into one amount", () => {
		const extracted = makeExtracted();
		extracted.receipt.items.splice(
			1,
			0,
			depositLine("DEPOSITO", 30),
			depositLine("VALE REEMBOLSO DEPOSITOS", -10),
		);
		extracted.receipt.depositCents = 5;
		const draft = createReceiptDraft(extracted);
		expect(names(draft)).toEqual(["Milk", "Bread"]);
		expect(draft.items.map((entry) => entry.id)).toEqual([0, 1]);
		expect(draft.nextItemId).toBe(2);
		expect(draft.depositCents).toBe(25);
		expect(draft.depositInput).toBe("0.25");
		expect(toExtractedReceipt(draft).receipt.depositCents).toBe(25);
	});

	it("takes a negative amount and normalises it on blur", () => {
		let draft = updateDepositInput(createReceiptDraft(makeExtracted()), "-0.1");
		expect(draft.depositCents).toBe(-10);
		draft = commitDeposit(draft);
		expect(draft.depositInput).toBe("-0.10");
	});

	it("blocks Save on a deposit the field can't read", () => {
		const draft = updateDepositInput(
			createReceiptDraft(makeExtracted()),
			"12abc",
		);
		expect(validateDraft(draft)).toBe(
			"Enter deposits as an amount, like 0.30 or -0.10",
		);
		expect(validateDraft(commitDeposit(draft))).toBeNull();
	});

	it("blanks the field again when cleared or zeroed", () => {
		let draft = updateDepositInput(createReceiptDraft(makeExtracted()), "0.30");
		draft = commitDeposit(updateDepositInput(draft, "0"));
		expect(draft).toMatchObject({ depositCents: 0, depositInput: "" });
		expect(
			draftMatchesExtraction(
				commitDeposit(updateDepositInput(draft, "")),
				makeExtracted(),
			),
		).toBe(true);
	});
});

describe("receipt discount", () => {
	const withBasketDiscount = (cents: number) => {
		const extracted = makeExtracted();
		extracted.receipt.basketDiscountCents = cents;
		return extracted;
	};

	it("offers the field only when the scan read a receipt discount", () => {
		expect(createReceiptDraft(makeExtracted())).not.toHaveProperty(
			"basketDiscountInput",
		);
		expect(createReceiptDraft(withBasketDiscount(0))).not.toHaveProperty(
			"basketDiscountInput",
		);
		expect(createReceiptDraft(withBasketDiscount(99)).basketDiscountInput).toBe(
			"0.99",
		);
	});

	it("tracks the typed amount and normalises it on commit", () => {
		const typed = updateBasketDiscountInput(
			createReceiptDraft(withBasketDiscount(99)),
			"0.5",
		);
		expect(typed.basketDiscountCents).toBe(50);
		const committed = commitBasketDiscount(typed);
		expect(committed.basketDiscountInput).toBe("0.50");
		expect(toExtractedReceipt(committed).receipt.basketDiscountCents).toBe(50);
	});

	it("reads a cleared field as no discount, and keeps the field", () => {
		const extracted = withBasketDiscount(99);
		const cleared = commitBasketDiscount(
			updateBasketDiscountInput(createReceiptDraft(extracted), ""),
		);
		expect(cleared.basketDiscountCents).toBeUndefined();
		expect(cleared.basketDiscountInput).toBe("");
		expect(toExtractedReceipt(cleared).receipt.basketDiscountCents).toBe(
			undefined,
		);
		expect(draftMatchesExtraction(cleared, extracted)).toBe(false);
	});

	it("lets Save through with the field blank or holding an amount", () => {
		const draft = createReceiptDraft(withBasketDiscount(99));
		expect(validateDraft(draft)).toBeNull();
		expect(validateDraft(updateBasketDiscountInput(draft, ""))).toBeNull();
	});

	it("never holds a negative or unreadable amount", () => {
		const draft = createReceiptDraft(withBasketDiscount(99));
		expect(
			updateBasketDiscountInput(draft, "-0.10").basketDiscountCents,
		).toBeUndefined();
		const junk = commitBasketDiscount(updateBasketDiscountInput(draft, "abc"));
		expect(junk.basketDiscountCents).toBeUndefined();
		expect(junk.basketDiscountInput).toBe("");
	});

	it("blocks Save on an amount it can't read", () => {
		const draft = updateBasketDiscountInput(
			createReceiptDraft(withBasketDiscount(99)),
			"-0.10",
		);
		expect(validateDraft(draft)).toBe(
			"Enter the receipt discount as an amount, like 0.50",
		);
	});
});

describe("removeItemDiscount", () => {
	it("puts a discounted line back at its gross price", () => {
		const draft = removeItemDiscount(createReceiptDraft(makeExtracted()), 1);
		const bread = draft.items[1];
		expect(bread.item).toMatchObject({
			grossPriceCents: 900,
			discountCents: 0,
			loyaltyDiscountCents: 0,
			totalPriceCents: 900,
			unitPriceCents: 900,
		});
		expect(bread.totalInput).toBe("9.00");
		expect(bread.unitInput).toBe("9.00");
	});

	it("keeps the gross as the total when the unit price rounds", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[1] = {
			...extracted.receipt.items[1],
			quantity: 3,
			unitPriceCents: 333,
			grossPriceCents: 1000,
			discountCents: 100,
			totalPriceCents: 900,
		};
		const { item } = removeItemDiscount(createReceiptDraft(extracted), 1)
			.items[1];
		expect(item.totalPriceCents).toBe(1000);
		expect(item.grossPriceCents - item.discountCents).toBe(
			item.totalPriceCents,
		);
		expect(item.unitPriceCents).toBe(333);
	});

	it("keeps a printed unit price that already prices the gross", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[1] = {
			...extracted.receipt.items[1],
			quantity: 0.5,
			unit: "kg",
			unitPriceCents: 1299,
			grossPriceCents: 650,
			discountCents: 50,
			totalPriceCents: 600,
		};
		const { item } = removeItemDiscount(createReceiptDraft(extracted), 1)
			.items[1];
		expect(item).toMatchObject({
			unitPriceCents: 1299,
			totalPriceCents: 650,
			discountCents: 0,
		});
	});

	it("works out a unit price the receipt didn't print", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[1] = {
			...extracted.receipt.items[1],
			quantity: null,
			unitPriceCents: null,
		};
		const { item } = removeItemDiscount(createReceiptDraft(extracted), 1)
			.items[1];
		expect(item).toMatchObject({ unitPriceCents: 900, totalPriceCents: 900 });
	});

	it("leaves the other lines alone", () => {
		const before = createReceiptDraft(makeExtracted());
		const after = removeItemDiscount(before, 1);
		expect(after.items[0]).toBe(before.items[0]);
	});
});

describe("draftsMatch", () => {
	it("matches a draft against itself and its own copy", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(draftsMatch(draft, structuredClone(draft))).toBe(true);
	});

	it("reports an edit made after a parked draft was reopened", () => {
		const parked = updateStore(
			createReceiptDraft(makeExtracted()),
			"name",
			"Lidl",
		);
		expect(draftsMatch(updateStore(parked, "name", "Aldi"), parked)).toBe(
			false,
		);
		const added = setItemProduct(addItem(parked), parked.nextItemId, BANANAS);
		expect(draftsMatch(added, parked)).toBe(false);
	});
});

describe("draftMatchesExtraction", () => {
	it("reports a freshly-created draft as matching its source", () => {
		const extracted = makeExtracted();
		expect(
			draftMatchesExtraction(createReceiptDraft(extracted), extracted),
		).toBe(true);
	});

	it("ignores extraction-time-only fields the form never round-trips", () => {
		// The loader's extraction carries `reconciliation` and `isPurchase`;
		// `toExtractedReceipt` emits neither, so a naive JSON compare would call
		// every untouched review edited.
		const base = makeExtracted();
		const extracted: ExtractedReceipt = {
			...base,
			receipt: {
				...base.receipt,
				isPurchase: true,
				reconciliation: { ok: true, failures: [] },
			},
		};
		expect(
			draftMatchesExtraction(createReceiptDraft(extracted), extracted),
		).toBe(true);
	});

	it("reports a store edit as diverged", () => {
		const extracted = makeExtracted();
		const draft = updateStore(createReceiptDraft(extracted), "name", "Edeka");
		expect(draftMatchesExtraction(draft, extracted)).toBe(false);
	});

	it("catches a per-line food-flag toggle, which the projection normalises", () => {
		// Both sides run through `createReceiptDraft`, so its `!== false` collapse
		// is exactly what could mask this edit if the projection regressed.
		const extracted = makeExtracted();
		const base = createReceiptDraft(extracted);

		expect(
			draftMatchesExtraction(
				updateItemField(base, 0, "pantryRelevant", false),
				extracted,
			),
		).toBe(false);
	});

	it("catches item price edits and row add/remove", () => {
		const extracted = makeExtracted();
		const base = createReceiptDraft(extracted);

		expect(
			draftMatchesExtraction(
				commitItemPrice(
					updateItemPriceInput(base, 0, "total", "9.99"),
					0,
					"total",
				),
				extracted,
			),
		).toBe(false);
		const added = setItemProduct(addItem(base), base.nextItemId, BANANAS);
		expect(draftMatchesExtraction(added, extracted)).toBe(false);
		expect(draftMatchesExtraction(removeItem(base, 0), extracted)).toBe(false);
	});

	it("honours the food-flag default on a line that predates the field", () => {
		// A line's `pantryRelevant` omitted: the projection defaults it to `true`
		// on both sides, so toggling it to `true` still matches and only `false`
		// diverges.
		const fresh = makeExtracted();
		const { pantryRelevant: _p, ...legacyItem } = fresh.receipt.items[0];
		const extracted = {
			...fresh,
			receipt: {
				...fresh.receipt,
				items: [legacyItem, ...fresh.receipt.items.slice(1)],
			},
		} as ExtractedReceipt;
		const base = createReceiptDraft(extracted);

		expect(
			draftMatchesExtraction(
				updateItemField(base, 0, "pantryRelevant", true),
				extracted,
			),
		).toBe(true);
		expect(
			draftMatchesExtraction(
				updateItemField(base, 0, "pantryRelevant", false),
				extracted,
			),
		).toBe(false);
	});
});

describe("money conversion", () => {
	it("reads an amount pasted with a euro sign, spaces or thousands", () => {
		expect(inputToCents("€2.50")).toBe(250);
		expect(inputToCents("2.50 €")).toBe(250);
		expect(inputToCents("1 234.56")).toBe(123456);
		expect(inputToCents("1.234.56")).toBe(123456);
		expect(inputToCents("1,234.56")).toBe(123456);
		expect(inputToCents("-3.20")).toBe(-320);
		expect(inputToCents("2.50.")).toBe(250);
	});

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

describe("a unit price the receipt didn't print", () => {
	/** One line, its unit price left out by the scan unless said otherwise. */
	function draftOf(
		overrides: Partial<ExtractedReceipt["receipt"]["items"][number]> = {},
	): ReceiptDraft {
		const extracted = makeExtracted();
		extracted.receipt.items = [
			{
				...extracted.receipt.items[0],
				rawName: "CLARA LÍQUIDA 300 ML",
				quantity: 1,
				unitPriceCents: null,
				grossPriceCents: 240,
				totalPriceCents: 240,
				...overrides,
			},
		];
		return createReceiptDraft(extracted);
	}

	it("shows what the line works out to, without claiming it was printed", () => {
		const [entry] = draftOf().items;
		expect(entry.unitInput).toBe("2.40");
		expect(entry.item.unitPriceCents).toBeNull();
	});

	it("reads a zero on a line that cost something the same way", () => {
		const [entry] = draftOf({ unitPriceCents: 0 }).items;
		expect(entry.unitInput).toBe("2.40");
		expect(toNetLine(entry.item).unitPriceCents).toBe(240);
	});

	it("divides by the quantity, and follows it", () => {
		const draft = draftOf({ quantity: 2, totalPriceCents: 480 });
		expect(draft.items[0].unitInput).toBe("2.40");
		const four = updateItemQuantityInput(draft, 0, "4");
		expect(four.items[0].unitInput).toBe("1.20");
		expect(four.items[0].item.totalPriceCents).toBe(480);
	});

	it("shows the price before a discount, as a printed one would be", () => {
		const draft = draftOf({ discountCents: 30, totalPriceCents: 210 });
		expect(draft.items[0].unitInput).toBe("2.40");
	});

	it("is the item's own price when no weight was printed", () => {
		const [entry] = draftOf({ unit: "kg", quantity: null }).items;
		expect(entry.unitInput).toBe("2.40");
		expect(isPricedPerMeasure(entry.item)).toBe(false);
	});

	it("replaces the 0.00 a draft parked earlier still holds", () => {
		const draft = draftOf();
		const parked = {
			...draft,
			items: [{ ...draft.items[0], unitInput: "0.00" }],
		};
		expect(resumeReceiptDraft(parked)).toEqual(draft);
	});
});

describe("Qty and Size", () => {
	type Item = ExtractedReceipt["receipt"]["items"][number];
	const bananas: Partial<Item> = {
		rawName: "BANANA",
		category: "PRODUCE",
		subcategory: "Fresh Fruit",
		unit: "kg",
		quantity: 0.514,
		unitPriceCents: 299,
		grossPriceCents: 154,
		totalPriceCents: 154,
	};
	function draftOf(overrides: Partial<Item>): ReceiptDraft {
		const extracted = makeExtracted();
		extracted.receipt.items = [
			{ ...extracted.receipt.items[0], discountCents: 0, ...overrides },
		];
		return createReceiptDraft(extracted);
	}
	const size = (draft: ReceiptDraft, text: string, id = 0) =>
		commitItemPackSize(updateItemPackSizeInput(draft, id, text), id);
	const qty = (draft: ReceiptDraft, text: string) =>
		commitItemQuantity(updateItemQuantityInput(draft, 0, text), 0);
	const shown = (draft: ReceiptDraft) => {
		const [entry] = draft.items;
		return [
			entry.quantityInput,
			packSizeInput(entry.item),
			entry.unitInput,
			entry.totalInput,
		];
	};

	it("changes nothing by passing through them", () => {
		for (const line of [
			bananas,
			{ ...bananas, quantity: null, unitPriceCents: null },
			{ ...bananas, quantity: null },
			{ ...bananas, unit: "pieces" as const, quantity: 2 },
		]) {
			const draft = draftOf(line);
			const after = commitItemPackSize(commitItemQuantity(draft, 0), 0);
			expect(draftsMatch(after, draft)).toBe(true);
			expect(shown(after)).toEqual(shown(draft));
		}
	});

	it("shows a weight as the size of one, and corrects it in place", () => {
		const draft = draftOf(bananas);
		expect(shown(draft)).toEqual(["1", "0.514 kg", "2.99", "1.54"]);
		for (const text of ["0,6 kg", "0.6kg", "600 g"]) {
			const heavier = size(draft, text);
			expect(shown(heavier)).toEqual(["1", "0.6 kg", "2.99", "1.54"]);
			expect(heavier.items[0].item).toMatchObject({
				unit: "kg",
				quantity: 0.6,
				unitPriceCents: 299,
			});
			expect(heavier.items[0].item.packSize).toBeUndefined();
		}
	});

	it("keeps the last weight while the new one is half typed", () => {
		const draft = updateItemPackSizeInput(draftOf(bananas), 0, "0.6");
		expect(packSizeInput(draft.items[0].item)).toBe("0.6");
		expect(draft.items[0].item.quantity).toBe(0.514);
		expect(validateDraft(draft)).toContain("size of item 1");
	});

	it("saves no weight when none is known", () => {
		const cleared = size(draftOf(bananas), "");
		expect(cleared.items[0].item).toMatchObject({ unit: "kg", quantity: null });
		expect(shown(cleared)[1]).toBe("");
		const filled = size(cleared, "0.514 kg");
		expect(shown(filled)).toEqual(["1", "0.514 kg", "2.99", "1.54"]);
	});

	it("keeps a price and a total apart when there is no weight between them", () => {
		const priced = draftOf({ ...bananas, quantity: null });
		expect(isPricedPerMeasure(priced.items[0].item)).toBe(true);
		const dearer = updateItemPriceInput(priced, 0, "unit", "3.10");
		expect(shown(dearer).slice(2)).toEqual(["3.10", "1.54"]);
		const retotalled = updateItemPriceInput(priced, 0, "total", "1.60");
		expect(shown(retotalled).slice(2)).toEqual(["2.99", "1.60"]);
		const cleared = commitItemPrice(
			updateItemPriceInput(priced, 0, "unit", ""),
			0,
			"unit",
		);
		expect(shown(cleared).slice(2)).toEqual(["1.54", "1.54"]);
		expect(isPricedPerMeasure(cleared.items[0].item)).toBe(false);

		const unpriced = draftOf({
			...bananas,
			quantity: null,
			unitPriceCents: 0,
		});
		const typed = updateItemPriceInput(unpriced, 0, "unit", "1.60");
		expect(shown(typed).slice(2)).toEqual(["1.60", "1.60"]);
		expect(typed.items[0].item).toMatchObject({
			unitPriceCents: null,
			grossPriceCents: 160,
			totalPriceCents: 160,
		});
	});

	it("keeps a price per kg when a discount comes off an unweighed line", () => {
		const draft = draftOf({
			...bananas,
			quantity: null,
			discountCents: 20,
			totalPriceCents: 134,
		});
		const [entry] = removeItemDiscount(draft, 0).items;
		expect(entry).toMatchObject({ unitInput: "2.99", totalInput: "1.54" });
		expect(entry.item).toMatchObject({ discountCents: 0, unitPriceCents: 299 });
	});

	it("reads a weight typed on a counted item as one sold by weight", () => {
		const counted = {
			...bananas,
			unit: "pieces" as const,
			quantity: 1,
			unitPriceCents: 154,
		};
		const weighed = size(draftOf(counted), "0.514 kg");
		expect(weighed.items[0].item).toMatchObject({
			unit: "kg",
			quantity: 0.514,
			unitPriceCents: null,
		});
		expect(shown(weighed)).toEqual(["1", "0.514 kg", "3.00", "1.54"]);
		// The receipt's price per kg, read as a price per piece, was right all along.
		const kept = size(draftOf({ ...counted, unitPriceCents: 299 }), "0.514 kg");
		expect(kept.items[0].item.unitPriceCents).toBe(299);
		// A size packs come in is a pack.
		const pack = size(draftOf(counted), "0.5 kg");
		expect(pack.items[0].item).toMatchObject({
			unit: "pieces",
			quantity: 1,
			packSize: "0.5 kg",
			unitPriceCents: 154,
		});
	});

	it("takes more than one of a weight as packs, and one of it as weighed", () => {
		const two = qty(draftOf(bananas), "2");
		expect(two.items[0].item).toMatchObject({ unit: "pieces", quantity: 2 });
		expect(shown(two)).toEqual(["2", "0.514 kg", "0.77", "1.54"]);
		const one = qty(two, "1");
		expect(one.items[0].item).toMatchObject({ unit: "kg", quantity: 0.514 });
		// Back to the printed 2.99, not the 3.00 the total divides to.
		expect(shown(one)).toEqual(["1", "0.514 kg", "2.99", "1.54"]);
		expect(draftsMatch(one, draftOf(bananas))).toBe(true);
		// Half a kilo comes back as weighed too, though packs come in that size.
		const half = draftOf({ ...bananas, quantity: 0.5, unitPriceCents: 308 });
		expect(qty(qty(half, "2"), "1").items[0].item).toMatchObject({
			unit: "kg",
			quantity: 0.5,
		});
	});

	it("puts a line with no weight back too", () => {
		const draft = draftOf({
			...bananas,
			quantity: null,
			unitPriceCents: null,
		});
		const two = qty(draft, "2");
		expect(two.items[0].item).toMatchObject({ unit: "pieces", quantity: 2 });
		expect(draftsMatch(qty(two, "1"), draft)).toBe(true);
	});

	it("doesn't bring back a price from before the total changed", () => {
		const two = qty(draftOf(bananas), "2");
		const dearer = updateItemPriceInput(two, 0, "total", "3.08");
		expect(shown(qty(dearer, "1"))).toEqual(["1", "0.514 kg", "5.99", "3.08"]);
	});

	it("goes back to one piece when a weight typed on it is cleared", () => {
		const counted = {
			...bananas,
			unit: "pieces" as const,
			quantity: 1,
			unitPriceCents: 154,
		};
		const weighed = size(draftOf(counted), "0.250 kg");
		expect(weighed.items[0].item.unit).toBe("kg");
		const cleared = size(weighed, "");
		expect(draftsMatch(cleared, draftOf(counted))).toBe(true);
		expect(size(cleared, "250 g").items[0].item).toMatchObject({
			unit: "pieces",
			packSize: "250 g",
		});
	});

	it("keeps a weight typed on a counted item one through later edits", () => {
		const counted = {
			...bananas,
			unit: "pieces" as const,
			quantity: 1,
			unitPriceCents: 154,
		};
		const weighed = size(draftOf(counted), "0.500 kg");
		expect(size(weighed, "0.6 kg").items[0].item).toMatchObject({
			unit: "kg",
			quantity: 0.6,
		});
		expect(qty(qty(weighed, "2"), "1").items[0].item).toMatchObject({
			unit: "kg",
			quantity: 0.5,
		});
	});

	it("brings back a printed price only while it belongs to the line", () => {
		const discounted = draftOf({
			...bananas,
			discountCents: 20,
			totalPriceCents: 134,
		});
		const two = qty(discounted, "2");
		// Retyped net of the discount, so 2.99 no longer makes this total.
		const retyped = updateItemPriceInput(two, 0, "unit", "0.67");
		expect(qty(retyped, "1").items[0].item.unitPriceCents).toBeNull();
		const undiscounted = removeItemDiscount(two, 0);
		expect(shown(qty(undiscounted, "1"))).toEqual([
			"1",
			"0.514 kg",
			"2.99",
			"1.54",
		]);
	});

	it("changes nothing when the same Qty is typed again", () => {
		const rolls = size(
			draftOf({ ...bananas, rawName: "PAO 12 UN" }),
			"12 pieces",
		);
		expect(shown(rolls)[1]).toBe("12 pieces");
		expect(shown(qty(rolls, "1"))).toEqual(shown(rolls));
	});

	it("never moves a total, or shows another price than it holds", () => {
		const sizes = ["", "0.514 kg", "0.6 kg", "250 g", "1 l", "6 pieces", "a"];
		const counts = ["1", "2", "", "0", "12"];
		// A fixed sequence of pseudo-random picks, so a failure repeats.
		let seed = 7;
		const pick = <T>(from: T[]): T => {
			seed = (seed * 48271) % 2147483647;
			return from[seed % from.length];
		};
		const starts = [
			bananas,
			{ ...bananas, quantity: null },
			{ ...bananas, quantity: null, unitPriceCents: null },
			{ ...bananas, discountCents: 20, totalPriceCents: 134 },
			{ ...bananas, unit: "pieces" as const, quantity: 1 },
			{ ...bananas, rawName: "ARROZ 1KG", unit: "pieces" as const },
		];
		for (let run = 0; run < 300; run++) {
			const before = draftOf(pick(starts));
			let draft = before;
			for (let step = 0; step < 6; step++) {
				draft = pick([true, false])
					? size(draft, pick(sizes))
					: qty(draft, pick(counts));
				const [{ item, unitInput }] = draft.items;
				const was = before.items[0].item;
				expect(item.totalPriceCents).toBe(was.totalPriceCents);
				expect(item.grossPriceCents).toBe(was.grossPriceCents);
				expect(unitInput).toBe(unitPriceToInput(item));
			}
		}
	});

	it("shows the item's price for a parked line with neither weight nor price", () => {
		const draft = draftOf({
			...bananas,
			quantity: null,
			unitPriceCents: null,
		});
		const [entry] = draft.items;
		const parked = {
			...draft,
			items: [{ ...entry, item: { ...entry.item, unitPriceCents: 0 } }],
		};
		expect(resumeReceiptDraft(parked)).toEqual(draft);
	});

	it("takes a count on a weighed item as a pack", () => {
		const draft = size(draftOf(bananas), "6 pieces");
		expect(draft.items[0].item).toMatchObject({ unit: "pieces", quantity: 1 });
		expect(shown(draft)).toEqual(["1", "6 pieces", "1.54", "1.54"]);
	});

	it("goes back to a counted item when a hand-added weight is cleared", () => {
		let draft = addItem(createReceiptDraft(makeExtracted()));
		draft = updateItemPriceInput(draft, 2, "total", "1.54");
		draft = size(draft, "0.514 kg", 2);
		expect(draft.items[2].item).toMatchObject({ unit: "kg", quantity: 0.514 });
		draft = size(draft, "", 2);
		expect(draft.items[2].item).toMatchObject({ unit: "pieces", quantity: 1 });
		expect(missingItemFields(draft.items[2])).not.toContain("quantity");
	});

	it("moves a weight out of Qty in a review parked before it had a size", () => {
		const draft = draftOf(bananas);
		const parked = {
			...draft,
			items: [{ ...draft.items[0], quantityInput: "0.514" }],
		};
		expect(resumeReceiptDraft(parked)).toEqual(draft);
	});
});

describe("passing through a price field without typing", () => {
	it("changes nothing on any kind of line", () => {
		const extracted = makeExtracted();
		const [milk] = extracted.receipt.items;
		extracted.receipt.items.push(
			// No unit price printed, and a total that doesn't divide evenly.
			{ ...milk, quantity: 3, unitPriceCents: null, totalPriceCents: 100 },
			// Weighed: 0.514 × 2.99 is 1.54, which divides back to 3.00 a kilo.
			{
				...milk,
				unit: "kg",
				quantity: 0.514,
				unitPriceCents: 299,
				totalPriceCents: 154,
			},
		);
		const before = createReceiptDraft(extracted);
		let after = before;
		for (const { id } of before.items) {
			after = commitItemPrice(after, id, "unit");
			after = commitItemPrice(after, id, "total");
		}
		expect(after).toEqual(before);
	});
});

describe("quantity input", () => {
	it("keeps every keystroke of a decimal quantity, unlike the raw parseFloat it replaces", () => {
		// This is the exact sequence typing 0.685 produces: `Number.parseFloat`
		// on a bare `item.quantity` write collapses "0." back to "0" mid-typing,
		// which used to make the trailing digits impossible to enter.
		let draft = createReceiptDraft(makeExtracted());
		for (const value of ["0", "0.", "0.6", "0.68", "0.685"]) {
			draft = updateItemQuantityInput(draft, 0, value);
		}
		expect(draft.items[0].quantityInput).toBe("0.685");
		expect(draft.items[0].item.quantity).toBe(0.685);
	});

	it("leaves the last parsed quantity in place while text mid-edit doesn't parse", () => {
		let draft = updateItemQuantityInput(
			createReceiptDraft(makeExtracted()),
			0,
			"1.5",
		);
		draft = updateItemQuantityInput(draft, 0, "");
		expect(draft.items[0].quantityInput).toBe("");
		expect(draft.items[0].item.quantity).toBe(1.5);
	});

	it("falls back to the last valid quantity when the field is blurred empty", () => {
		let draft = updateItemQuantityInput(
			createReceiptDraft(makeExtracted()),
			0,
			"",
		);
		draft = commitItemQuantity(draft, 0);
		// Row 0 (Milk) started at quantity 2 — an emptied field on blur reverts
		// to it rather than committing a stray zero.
		expect(draft.items[0].quantityInput).toBe("2");
		expect(draft.items[0].item.quantity).toBe(2);
	});

	it("keeps a typed negative in the raw text but never syncs it into item.quantity", () => {
		// A bare `type="number"` input does accept "-" as a keystroke even with
		// `min={0}`, so this has to be handled here rather than trusted to the
		// browser. If a negative synced through, `commitItemQuantity`'s
		// "fall back to the last valid quantity" on blur would have nothing
		// valid left to fall back to — it reads this same `item.quantity`.
		const draft = updateItemQuantityInput(
			createReceiptDraft(makeExtracted()),
			0,
			"-3",
		);
		expect(draft.items[0].quantityInput).toBe("-3");
		// Row 0 (Milk) started at quantity 2 — untouched by the rejected sync.
		expect(draft.items[0].item.quantity).toBe(2);
	});

	it("reverts a negative quantity to the last valid one on blur", () => {
		let draft = updateItemQuantityInput(
			createReceiptDraft(makeExtracted()),
			0,
			"-3",
		);
		draft = commitItemQuantity(draft, 0);
		// Row 0 (Milk) started at quantity 2 — a negative on blur reverts to it
		// rather than committing a quantity that can't exist on a receipt.
		expect(draft.items[0].quantityInput).toBe("2");
		expect(draft.items[0].item.quantity).toBe(2);
	});

	it("commits a valid typed quantity as-is", () => {
		let draft = updateItemQuantityInput(
			createReceiptDraft(makeExtracted()),
			0,
			"0.685",
		);
		draft = commitItemQuantity(draft, 0);
		expect(draft.items[0].quantityInput).toBe("0.685");
		expect(draft.items[0].item.quantity).toBe(0.685);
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

describe("withoutBlankItems", () => {
	const base = createReceiptDraft(makeExtracted());
	const added = addItem(base);
	const id = base.nextItemId;

	it("leaves out a new item with nothing typed in it, which is no change", () => {
		expect(withoutBlankItems(added).items).toEqual(base.items);
		expect(draftsMatch(added, base)).toBe(true);
		expect(resumeReceiptDraft(added).items).toHaveLength(base.items.length);
	});

	it("keeps one from the first thing typed in it", () => {
		for (const typed of [
			updateItemPriceInput(added, id, "total", "1"),
			updateItemQuantityInput(added, id, "2"),
			updateItemPackSizeInput(added, id, "500 g"),
			commitItemPackSize(updateItemPackSizeInput(added, id, "0.514 kg"), id),
			setItemProduct(added, id, BANANAS),
		]) {
			expect(withoutBlankItems(typed)).toBe(typed);
			expect(draftsMatch(typed, base)).toBe(false);
		}
	});

	it("keeps a scanned item that has no name", () => {
		const unread = updateItemField(base, base.items[0].id, "rawName", "");
		expect(withoutBlankItems(unread)).toBe(unread);
	});
});

describe("addItem / removeItem", () => {
	it("never reuses an id, so a new row cannot inherit a removed row's state", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(draft, 1);
		draft = addItem(draft);
		expect(draft.items.map((entry) => entry.id)).toEqual([0, 2]);
	});

	it("starts a new row with every field empty except a prefilled quantity of 1", () => {
		const draft = addItem(createReceiptDraft(makeExtracted()));
		expect(draft.items[2]).toMatchObject({
			quantityInput: "1",
			unitInput: "",
			totalInput: "",
			manual: true,
			item: { rawName: "", quantity: 1, totalPriceCents: 0 },
		});
	});

	it("lets a hand-added row be weighed, keeping its typed total and deriving the unit price", () => {
		let draft = addItem(createReceiptDraft(makeExtracted()));
		expect(draft.items[2].item.unit).toBe("pieces");
		draft = updateItemPriceInput(draft, 2, "total", "3.00");
		draft = updateItemPackSizeInput(draft, 2, "1.500 kg");
		draft = commitItemPackSize(draft, 2);
		expect(draft.items[2].item).toMatchObject({
			unit: "kg",
			quantity: 1.5,
			totalPriceCents: 300,
			unitPriceCents: 200,
		});
		expect(missingItemFields(draft.items[2])).not.toContain("quantity");
	});

	it("leaves the totals alone when a hand-added row is removed", () => {
		// Adding a line and taking it back out is a no-op, not a €3 exclusion
		// the reconciliation cue keeps netting against the total.
		let draft = addItem(createReceiptDraft(makeExtracted()));
		draft = updateItemPriceInput(draft, 2, "total", "3.00");
		draft = removeItem(draft, 2);
		expect(draft.excludedCents).toBe(0);
		expect(draft.totalPaidCents).toBe(1250);
	});

	it("adds a removed item's price to excludedCents", () => {
		// Bread is 852 cents (see makeExtracted).
		const draft = removeItem(createReceiptDraft(makeExtracted()), 1);
		expect(draft.excludedCents).toBe(852);
	});

	it("leaves the totals alone when the one item too much is removed", () => {
		const extracted = makeExtracted();
		// Bread was read onto a receipt for Milk alone.
		extracted.receipt.totalPaidCents = 398;
		const draft = removeItem(createReceiptDraft(extracted), 1);
		expect(draft.excludedCents).toBe(0);
		expect(draft.totalPaidCents).toBe(398);
	});

	it("accumulates excludedCents across more than one removal", () => {
		// Milk (398) then Bread (852).
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(draft, 0);
		draft = removeItem(draft, 1);
		expect(draft.excludedCents).toBe(1250);
	});

	it("shrinks totalPaidCents when removing a line flagged non-food, instead of tracking excludedCents", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = updateItemField(draft, 1, "pantryRelevant", false); // Bread, 852 cents.
		draft = removeItem(draft, 1);

		expect(draft.totalPaidCents).toBe(1250 - 852);
		expect(draft.totalPaidInput).toBe("3.98");
		expect(draft.excludedCents).toBe(0);
	});

	it("accumulates totalPaidCents shrinkage across more than one non-food removal", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = updateItemField(draft, 0, "pantryRelevant", false); // Milk, 398 cents.
		draft = updateItemField(draft, 1, "pantryRelevant", false); // Bread, 852 cents.
		draft = removeItem(draft, 0);
		draft = removeItem(draft, 1);

		expect(draft.totalPaidCents).toBe(0);
		expect(draft.totalPaidInput).toBe("0.00");
		expect(draft.excludedCents).toBe(0);
	});

	it("keeps a non-food removal and a regular removal from double-counting each other", () => {
		// Bread flagged non-food (shrinks the total); Milk left food-flagged
		// (tracked in excludedCents instead) — the two mechanisms must not
		// touch each other's ledger.
		let draft = createReceiptDraft(makeExtracted());
		draft = updateItemField(draft, 1, "pantryRelevant", false); // Bread, 852 cents.
		draft = removeItem(draft, 1); // Non-food path: shrinks the total.
		draft = removeItem(draft, 0); // Regular path: Milk, 398 cents.

		expect(draft.totalPaidCents).toBe(1250 - 852);
		expect(draft.excludedCents).toBe(398);
	});
});

describe("commitTotalPaid", () => {
	it("clears excludedCents, since a hand-typed total is already reconciled", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(draft, 1);
		expect(draft.excludedCents).toBe(852);

		draft = commitTotalPaid(updateTotalPaidInput(draft, "3.98"));
		expect(draft.excludedCents).toBe(0);
	});
});

describe("firstProblem", () => {
	it("says which item stops a save, or that it is the receipt", () => {
		const draft = createReceiptDraft(makeExtracted());
		expect(firstProblem(draft)).toBeNull();
		expect(firstProblem(updateStore(draft, "name", ""))).toEqual({
			message: "Enter a store name",
			itemId: null,
		});
		expect(firstProblem(addItem(draft))).toMatchObject({ itemId: 2 });
		const tooMany = updateItemPriceInput(draft, 1, "total", "99999999");
		expect(firstProblem(tooMany)).toMatchObject({ itemId: 1 });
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
		expect(validateDraft(draft)).toBe("Enter a store name");
	});

	it("rejects a receipt with no items", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = removeItem(removeItem(draft, 0), 1);
		expect(validateDraft(draft)).toBe("Add at least 1 item");
	});

	it("rejects a transaction date that will not parse", () => {
		const draft = updateTransactionDate(
			createReceiptDraft(makeExtracted()),
			"0309-26-09T19:08:39",
		);
		expect(validateDraft(draft)).toBe("Enter a transaction date");
	});

	it("refuses a hand-added row until it has a product and a price", () => {
		let draft = addItem(createReceiptDraft(makeExtracted()));
		expect(validateDraft(draft)).toBe("Item 3 needs a product and a price");

		draft = updateItemPriceInput(draft, 2, "total", "1.20");
		expect(validateDraft(draft)).toBe("Item 3 needs a product");

		draft = setItemProduct(draft, 2, BANANAS);
		expect(validateDraft(draft)).toBeNull();
	});

	it("refuses a hand-added row with a zero or blank quantity", () => {
		let draft = addItem(createReceiptDraft(makeExtracted()));
		draft = setItemProduct(draft, 2, BANANAS);
		draft = updateItemPriceInput(draft, 2, "total", "1.20");
		expect(validateDraft(draft)).toBeNull();

		draft = commitItemQuantity(updateItemQuantityInput(draft, 2, ""), 2);
		expect(validateDraft(draft)).toBe("Item 3 needs a quantity");
	});

	it("counts the items instead when several are unfinished", () => {
		const draft = addItem(addItem(createReceiptDraft(makeExtracted())));
		expect(validateDraft(draft)).toBe(
			"2 items need a look before you can save",
		);
	});

	it("still accepts an implausible but real date", () => {
		const draft = updateTransactionDate(
			createReceiptDraft(makeExtracted()),
			"0309-01-01T00:00:00",
		);
		expect(validateDraft(draft)).toBeNull();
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
		// Quantity 1, so the unit price is carried along with the total too —
		// note this replaces the printed 9.00 with the derived net 7.52, on
		// purpose: it's the same number toNetLine would derive at persistence,
		// now shown rather than computed silently after review closes.
		expect(item.unitPriceCents).toBe(752);
	});

	it("takes a typed unit price as the net one and carries the total with it", () => {
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			1,
			"unit",
			"9.50",
		);
		const item = bread(draft);
		expect(item.unitPriceCents).toBe(950);
		// The model's decomposition no longer describes a line a human retyped,
		// and quantity 1 means the new total is simply the new unit price.
		expect(item.discountCents).toBe(0);
		expect(item.grossPriceCents).toBe(950);
		expect(item.totalPriceCents).toBe(950);
		// ...and that is what makes toNetLine keep it rather than re-derive it.
		expect(toNetLine(item).unitPriceCents).toBe(950);
		// The total input the user never touched now shows the carried value.
		expect(draft.items[1].totalInput).toBe("9.50");
	});

	it("also resets a loyalty-card discount, not just the general one, when a unit price is typed", () => {
		// Printed at 2.00, taken down to 1.50 by a Lidl Plus discount — the
		// whole 50c cut is the loyalty one. Leaving `loyaltyDiscountCents` behind
		// after a retype would read as "discounted below the printed price by
		// more than the printed price" (and, in price history, plot a unit
		// price higher than what was actually paid).
		const extracted: ExtractedReceipt = {
			store: { name: "Lidl", address: null },
			receipt: {
				transactionDate: "2026-03-15T12:00:00.000Z",
				totalPaidCents: 150,
				currency: "EUR",
				items: [
					{
						rawName: "Milk",
						category: "DAIRY",
						subcategory: "Milk & Cream",
						productType: "milk",
						quantity: 1,
						unit: "pieces",
						unitPriceCents: 150,
						grossPriceCents: 200,
						discountCents: 50,
						loyaltyDiscountCents: 50,
						totalPriceCents: 150,
						taxClass: "A",
						taxRatePercent: 6,
						pantryRelevant: true,
					},
				],
			},
		};
		const draft = updateItemPriceInput(
			createReceiptDraft(extracted),
			0,
			"unit",
			"1.80",
		);
		const item = draft.items[0].item;
		expect(item.discountCents).toBe(0);
		expect(item.loyaltyDiscountCents).toBe(0);
		expect(item.totalPriceCents).toBe(180);
		expect(item.grossPriceCents).toBe(180);
	});

	it("carries a unit-price edit through a quantity other than one", () => {
		// Milk is quantity 2 at 1.99 each — editing the unit price to 2.09 must
		// move the total to 4.18, not leave it at the old 3.98.
		const draft = updateItemPriceInput(
			createReceiptDraft(makeExtracted()),
			0,
			"unit",
			"2.09",
		);
		const item = draft.items[0].item;
		expect(item.unitPriceCents).toBe(209);
		expect(item.discountCents).toBe(0);
		expect(item.grossPriceCents).toBe(418);
		expect(item.totalPriceCents).toBe(418);
		expect(draft.items[0].totalInput).toBe("4.18");
	});

	it("carries a total edit back to the unit price through quantity", () => {
		// Same Milk row: editing the total to 5.00 for 2 units means 2.50 each.
		const draft = commitItemPrice(
			updateItemPriceInput(
				createReceiptDraft(makeExtracted()),
				0,
				"total",
				"5.00",
			),
			0,
			"total",
		);
		const item = draft.items[0].item;
		expect(item.totalPriceCents).toBe(500);
		expect(item.unitPriceCents).toBe(250);
		expect(draft.items[0].unitInput).toBe("2.50");
	});

	it("cannot derive a unit price from a zero quantity, so it keeps the total", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = commitItemQuantity(updateItemQuantityInput(draft, 0, "0"), 0);
		draft = commitItemPrice(
			updateItemPriceInput(draft, 0, "total", "3.00"),
			0,
			"total",
		);
		const item = draft.items[0].item;
		expect(item.totalPriceCents).toBe(300);
		// Nothing to divide by — there is no per-unit price to report.
		expect(item.unitPriceCents).toBe(300);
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

describe("the per-line food flag", () => {
	it("carries Pass 2's non-food verdict into the draft and back out", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[1].pantryRelevant = false;

		const draft = createReceiptDraft(extracted);
		expect(draft.items[1].item.pantryRelevant).toBe(false);

		expect(toExtractedReceipt(draft).receipt.items[1]).toMatchObject({
			pantryRelevant: false,
		});
	});

	it("defaults a line written before the flag existed to food", () => {
		// A `pending_receipts` row is stored JSON replayed days later, so a
		// review opened after this shipped can be reading one that predates it.
		// Missing means nobody judged, which is not the same as "non-food".
		const fresh = makeExtracted();
		const { pantryRelevant: _i, ...legacyFirstItem } = fresh.receipt.items[0];
		const extracted = {
			...fresh,
			receipt: {
				...fresh.receipt,
				items: [legacyFirstItem, ...fresh.receipt.items.slice(1)],
			},
		} as ExtractedReceipt;

		const draft = createReceiptDraft(extracted);
		expect(draft.items[0].item.pantryRelevant).toBe(true);
	});

	it("lets the user overrule the model on a line", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[0].pantryRelevant = false;

		const draft = updateItemField(
			createReceiptDraft(extracted),
			0,
			"pantryRelevant",
			true,
		);
		expect(draft.items[0].item.pantryRelevant).toBe(true);
	});

	it("treats a row the user typed as food", () => {
		const draft = addItem(createReceiptDraft(makeExtracted()));
		expect(draft.items[draft.items.length - 1].item.pantryRelevant).toBe(true);
	});
});

describe("the product of an item", () => {
	/** A receipt whose first item is this one. */
	function draftWith(changes: Partial<ExtractedReceiptItem>): ReceiptDraft {
		const { store, receipt } = makeExtracted();
		const [first, ...rest] = receipt.items;
		return createReceiptDraft({
			store,
			receipt: { ...receipt, items: [{ ...first, ...changes }, ...rest] },
		});
	}
	const blank = { productType: "", subcategory: "Cut Fruit & Vegetables" };

	it("brings its place and whether it is food", () => {
		let draft = createReceiptDraft(makeExtracted());
		const { rawName } = draft.items[0].item;
		draft = setItemProduct(draft, 0, { name: "Sponges", ...NOT_FOOD });
		expect(draft.items[0].item).toMatchObject({
			rawName,
			productType: "Sponges",
			...NOT_FOOD,
			pantryRelevant: false,
		});
		draft = setItemProduct(draft, 0, BANANAS);
		expect(draft.items[0].item).toMatchObject({
			productType: "Bananas",
			category: "PRODUCE",
			pantryRelevant: true,
		});
	});

	it("is needed where the scan found none on the list", () => {
		const draft = draftWith({
			category: "PRODUCE",
			subcategory: "Fresh Vegetables",
			productType: "Black garlic",
			scanPick: {
				productId: null,
				suggested: { name: "Black garlic" },
			},
		});
		expect(describeUnfinished(draft)).toBe("Item 1 needs a product");
		expect(isToCheck(draft.items[0])).toBe(true);

		const picked = setItemProduct(draft, 0, BLACK_GARLIC);
		expect(describeUnfinished(picked)).toBeNull();
		expect(isToCheck(picked.items[0])).toBe(false);
	});

	it("is worth checking, but not waited for, while it is a guess", () => {
		const draft = draftWith({
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
			productType: "Bananas",
			scanPick: { productId: "bananas", choices: ["bananas", "plantains"] },
		});
		expect(isToCheck(draft.items[0])).toBe(true);
		expect(describeUnfinished(draft)).toBeNull();
		// Picking the one that was there already is an answer too.
		const [confirmed] = setItemProduct(draft, 0, BANANAS).items;
		expect(confirmed.item.scanPick?.answered).toBe(true);
		expect(isToCheck(confirmed)).toBe(false);
	});

	it("is needed when only the printed name says it, from somewhere else", () => {
		const draft = draftWith({
			...blank,
			rawName: "BANANAS",
			category: "PRODUCE",
		});
		expect(missingItemFields(draft.items[0])).toEqual(["product"]);
		const inPlace = draftWith({
			...blank,
			rawName: "BANANAS",
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
		});
		expect(missingItemFields(inPlace.items[0])).toEqual([]);
	});

	it("needs a category when it isn't on the list and has no place", () => {
		const nowhere = draftWith({
			...blank,
			subcategory: "",
			productType: "Black garlic",
		});
		expect(missingItemFields(nowhere.items[0])).toEqual(["category"]);
		// A listed one has a home, so picking it again is all it takes.
		const listed = draftWith({
			...blank,
			subcategory: "",
			productType: "Bananas",
		});
		expect(missingItemFields(listed.items[0])).toEqual(["product"]);
	});

	it("is moved with every item of it on the receipt, and no other", () => {
		let draft = createReceiptDraft(makeExtracted());
		draft = setItemProduct(draft, 0, BLACK_GARLIC);
		draft = setItemProduct(draft, 1, { ...BLACK_GARLIC, name: "black Garlic" });
		draft = setItemProduct(addItem(draft), 2, BANANAS);
		const moved = setItemPlace(draft, 0, NOT_FOOD);
		expect(moved.items.map(({ item }) => item.subcategory)).toEqual([
			"Not Food",
			"Not Food",
			"Fresh Fruit",
		]);
		expect(moved.items.map(({ item }) => item.pantryRelevant)).toEqual([
			false,
			false,
			true,
		]);
	});
});

describe("a hand-added row", () => {
	const added = () => addItem(createReceiptDraft(makeExtracted()));

	it("lists what it still needs, and nothing for a scanned row", () => {
		const draft = added();
		expect(missingItemFields(draft.items[2])).toEqual(["product", "price"]);
		expect(missingItemFields(draft.items[0])).toEqual([]);
	});

	it("lists a blanked-out quantity as missing too", () => {
		const draft = commitItemQuantity(
			updateItemQuantityInput(added(), 2, ""),
			2,
		);
		const missing = missingItemFields(draft.items[2]);
		expect(missing).toEqual(["product", "quantity", "price"]);
		expect(listMissing(missing)).toBe("a product, a quantity and a price");
	});

	it("goes by its product's name until it was given one of its own", () => {
		let draft = setItemProduct(added(), 2, BANANAS);
		expect(draft.items[2].item.rawName).toBe("Bananas");
		draft = setItemProduct(draft, 2, BLACK_GARLIC);
		expect(draft.items[2].item.rawName).toBe("Black garlic");

		const named = updateItemField(draft, 2, "rawName", "Alho");
		const kept = setItemProduct(named, 2, BANANAS);
		expect(kept.items[2].item.rawName).toBe("Alho");
	});

	it("takes its product's name when it was parked without one", () => {
		const parked = updateItemField(
			setItemProduct(added(), 2, BANANAS),
			2,
			"rawName",
			"",
		);
		const { items } = resumeReceiptDraft(parked);
		expect(items[2].item.rawName).toBe("Bananas");
	});

	it("keeps a blank quantity and price blank on blur", () => {
		let draft = updateItemQuantityInput(added(), 2, "");
		draft = commitItemQuantity(draft, 2);
		draft = commitItemPrice(draft, 2, "total");
		expect(draft.items[2]).toMatchObject({
			quantityInput: "",
			totalInput: "",
			item: { quantity: null, totalPriceCents: 0 },
		});
	});

	it("re-derives its hidden unit price when the quantity changes", () => {
		let draft = updateItemPriceInput(added(), 2, "total", "3.00");
		draft = updateItemQuantityInput(draft, 2, "2");
		expect(draft.items[2].item).toMatchObject({
			totalPriceCents: 300,
			unitPriceCents: 150,
		});
	});

	it("never sends its draft-only marker to the server", () => {
		const receipt = toExtractedReceipt(added());
		expect(receipt.receipt.items[2]).not.toHaveProperty("manual");
	});
});
