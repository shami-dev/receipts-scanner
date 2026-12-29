import { describe, expect, it } from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { linePackSize } from "~/lib/pack-size";
import {
	addItem,
	createReceiptDraft,
	removeItem,
	updateItemField,
	updateItemPackSizeInput,
	updateItemPriceInput,
} from "~/lib/receipt-draft";
import {
	parseReceiptDraft,
	parseReceiptDraftJson,
} from "~/lib/receipt-draft-schema";

const EXTRACTED: ExtractedReceipt = {
	store: { name: "CONTINENTE", address: "Rua Joao Mendonca, 505" },
	receipt: {
		transactionDate: "2026-10-22T18:04:00",
		totalPaidCents: 855,
		currency: "EUR",
		basketDiscountCents: 50,
		items: [
			{
				rawName: "MASSA NINHOS C/OVOS",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 189,
				grossPriceCents: 189,
				discountCents: 0,
				totalPriceCents: 189,
				taxClass: "A",
				taxRatePercent: 6,
				category: "PANTRY",
				subcategory: "Pasta, Rice & Grains",
				productType: "Pasta",
				pantryRelevant: true,
			},
			{
				rawName: "DIOSPIRO MADURO",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 399,
				grossPriceCents: 399,
				discountCents: 0,
				totalPriceCents: 399,
				taxClass: "A",
				taxRatePercent: 6,
				category: "PRODUCE",
				subcategory: "",
				productType: "Persimmon",
				pantryRelevant: true,
			},
		],
	},
};

/** Part-way through a review: a scanned row removed, a hand-added row still blank, a price mid-typing. */
function unfinishedDraft() {
	const started = removeItem(createReceiptDraft(EXTRACTED), 1);
	const withManual = addItem(started);
	return updateItemPriceInput(withManual, 0, "total", "1.");
}

describe("parseReceiptDraft", () => {
	it("round-trips an unfinished draft through JSON unchanged", () => {
		const draft = unfinishedDraft();
		const parsed = parseReceiptDraftJson(JSON.stringify(draft));
		expect(parsed).toEqual(draft);
		// What a `toExtractedReceipt` round trip would have lost.
		expect(parsed?.items[1]?.manual).toBe(true);
		expect(parsed?.items[1]?.item.rawName).toBe("");
		expect(parsed?.items[0]?.totalInput).toBe("1.");
		expect(parsed?.excludedCents).toBe(399);
		expect(parsed?.basketDiscountInput).toBe("0.50");
	});

	it("drops a field the item list no longer knows rather than refusing it", () => {
		const draft = createReceiptDraft(EXTRACTED);
		const json = JSON.parse(JSON.stringify(draft));
		json.items[0].item.retiredField = "x";
		const parsed = parseReceiptDraft(json);
		expect(parsed).not.toBeNull();
		expect(parsed?.items[0]?.item).not.toHaveProperty("retiredField");
	});

	it("keeps a typed or cleared size", () => {
		let draft = updateItemPackSizeInput(unfinishedDraft(), 0, "500 g");
		expect(parseReceiptDraftJson(JSON.stringify(draft))).toEqual(draft);
		draft = updateItemPackSizeInput(draft, 0, "");
		expect(parseReceiptDraftJson(JSON.stringify(draft))).toEqual(draft);
	});

	it("keeps how an item was sold before a typed weight", () => {
		const draft = updateItemPackSizeInput(unfinishedDraft(), 0, "0.514 kg");
		expect(draft.items[0].soldBefore?.unit).toBe("pieces");
		expect(parseReceiptDraftJson(JSON.stringify(draft))).toEqual(draft);
	});

	it("keeps the size typed last time", () => {
		const draft = updateItemField(unfinishedDraft(), 0, "knownPackSize", {
			size: "500 g",
			lastTime: { productKey: "MASSA", chainKey: "LIDL", otherStore: true },
		});
		expect(parseReceiptDraftJson(JSON.stringify(draft))).toEqual(draft);
	});

	it("reopens a draft parked before sizes, which then follow the name", () => {
		const parked = JSON.parse(
			JSON.stringify(
				updateItemField(unfinishedDraft(), 0, "rawName", "MASSA 500G"),
			),
		);
		expect(parked.items[0].item).not.toHaveProperty("packSize");
		const draft = parseReceiptDraft(parked);
		expect(draft && linePackSize(draft.items[0].item)?.label).toBe("500 g");
	});

	it("refuses money that isn't integer cents", () => {
		const draft = { ...createReceiptDraft(EXTRACTED), totalPaidCents: 8.55 };
		expect(parseReceiptDraft(draft)).toBeNull();
	});

	it("refuses a category off the fixed list", () => {
		const draft = JSON.parse(JSON.stringify(createReceiptDraft(EXTRACTED)));
		draft.items[0].item.category = "TOYS";
		expect(parseReceiptDraft(draft)).toBeNull();
	});

	it("reopens a hand-added item parked while its category was picked by hand", () => {
		const parked = JSON.parse(JSON.stringify(unfinishedDraft()));
		parked.items[1].manual = { categoryChosen: true };
		expect(parseReceiptDraft(parked)?.items[1]?.manual).toBe(true);
	});

	it("keeps an answer to what the scan wasn't sure of", () => {
		const draft = createReceiptDraft(EXTRACTED);
		draft.items[0].item.scanPick = {
			productId: "pasta",
			choices: ["pasta", "fresh-pasta"],
			answered: true,
		};
		expect(parseReceiptDraftJson(JSON.stringify(draft))).toEqual(draft);
	});

	it("refuses row ids that would collide with the next Add item", () => {
		const draft = createReceiptDraft(EXTRACTED);
		expect(parseReceiptDraft({ ...draft, nextItemId: 1 })).toBeNull();
		const repeated = {
			...draft,
			items: draft.items.map((entry) => ({ ...entry, id: 0 })),
		};
		expect(parseReceiptDraft(repeated)).toBeNull();
	});

	it("refuses anything that isn't a draft", () => {
		expect(parseReceiptDraft(null)).toBeNull();
		expect(parseReceiptDraft(EXTRACTED)).toBeNull();
		expect(parseReceiptDraftJson("{not json")).toBeNull();
	});

	it("refuses a payload far larger than any receipt's", () => {
		expect(parseReceiptDraftJson(" ".repeat(300 * 1024))).toBeNull();
	});
});
