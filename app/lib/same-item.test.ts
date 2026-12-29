import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	createReceiptDraft,
	removeItem,
	setChangeElsewhere,
	setItemProduct,
	updateItemField,
} from "~/lib/receipt-draft";
import {
	changesElsewhere,
	findSameItems,
	type ItemElsewhere,
	otherReceiptsToChange,
} from "~/lib/same-item";

const PASTEURIZED = "DAIRY:eggs:pasteurized-egg-whites";
const LIQUID = "DAIRY:eggs:liquid-egg-whites";

const eggWhites: ExtractedReceiptItem = {
	rawName: "Clara de ovo 320 ml",
	category: "DAIRY",
	subcategory: "Eggs",
	productType: "Pasteurized Egg Whites",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 219,
	grossPriceCents: 219,
	discountCents: 0,
	totalPriceCents: 219,
	taxClass: "B",
	taxRatePercent: 6,
	pantryRelevant: true,
};

const elsewhere = (
	receiptId: string,
	rawName: string,
	productKey = PASTEURIZED,
): ItemElsewhere => ({
	receiptId,
	rawName,
	productKey,
	productId: `${rawName}/${productKey}`,
});

const draft = createReceiptDraft({
	store: { name: "FROIZ", address: null },
	receipt: {
		transactionDate: "2026-12-15T12:00:00.000Z",
		totalPaidCents: 219,
		currency: "EUR",
		items: [eggWhites],
	},
});
const [saved] = draft.items;

function edit(changes: Partial<ExtractedReceiptItem>) {
	const {
		rawName,
		productType: name,
		category,
		subcategory,
	} = {
		...eggWhites,
		...changes,
	};
	const renamed = updateItemField(draft, saved.id, "rawName", rawName);
	return setItemProduct(renamed, saved.id, { name, category, subcategory })
		.items[0];
}

describe("findSameItems", () => {
	it("matches a name however it is spelled, but not another size or name", () => {
		expect(
			findSameItems(
				[eggWhites.rawName],
				[
					elsewhere("a", "CLARA DE OVO 320ML"),
					elsewhere("b", "Clara de ovo 0,32 L"),
					elsewhere("c", "Clara de ovo 500 ml"),
					elsewhere("d", "Clara de ovo bio 320 ml"),
				],
			),
		).toEqual({ "CLARA DE OVO 320ML": { [PASTEURIZED]: ["a", "b"] } });
	});

	it("never matches names with nothing to compare", () => {
		expect(findSameItems(["—"], [elsewhere("a", "***")])).toEqual({});
	});
});

describe("otherReceiptsToChange", () => {
	const sameItems = findSameItems(
		[eggWhites.rawName],
		[
			elsewhere("a", eggWhites.rawName),
			// Once more on the same receipt, spelled and filed differently.
			elsewhere("a", "CLARA DE OVO 320ML", "OTHER:other-food:egg"),
			elsewhere("b", eggWhites.rawName),
			elsewhere("c", eggWhites.rawName, LIQUID),
		],
	);

	it("counts the receipts filed differently from the fix, each once", () => {
		expect(
			otherReceiptsToChange(
				saved,
				edit({ productType: "Liquid Egg Whites" }),
				sameItems,
			),
		).toBe(2);
		expect(
			otherReceiptsToChange(
				saved,
				edit({ category: "OTHER", subcategory: "Other Food" }),
				sameItems,
			),
		).toBe(3);
	});

	it.each<[string, Partial<ExtractedReceiptItem>]>([
		["nothing changed", {}],
		["only its capitals changed", { productType: "pasteurized egg whites" }],
		["it has no place yet", { category: "PRODUCE", subcategory: "" }],
		[
			"it was given another name",
			{ productType: "Liquid Egg Whites", rawName: "Gema de ovo" },
		],
	])("offers nothing when %s", (_, changes) => {
		expect(otherReceiptsToChange(saved, edit(changes), sameItems)).toBe(0);
	});

	it("offers nothing when a product the account added is only moved", () => {
		// It has one home, so the other receipts follow by themselves.
		const added = { "DAIRY:eggs": ["Pasteurized Egg Whites"] };
		const moved = edit({ category: "OTHER", subcategory: "Other Food" });
		expect(otherReceiptsToChange(saved, moved, sameItems, added)).toBe(0);
		expect(otherReceiptsToChange(saved, moved, sameItems)).toBe(3);
	});

	it("offers nothing for an item added by hand", () => {
		expect(
			otherReceiptsToChange(
				undefined,
				edit({ productType: "Liquid Egg Whites" }),
				sameItems,
			),
		).toBe(0);
	});
});

describe("changesElsewhere", () => {
	const milk = { ...eggWhites, rawName: "Leite 1 L", productType: "Milk" };
	const twice = createReceiptDraft({
		store: { name: "FROIZ", address: null },
		receipt: {
			transactionDate: "2026-12-15T12:00:00.000Z",
			totalPaidCents: 657,
			currency: "EUR",
			items: [milk, eggWhites, eggWhites],
		},
	});
	const [milkId, firstId, secondId] = twice.items.map((entry) => entry.id);
	const sameItems = findSameItems(
		[eggWhites.rawName],
		[elsewhere("a", eggWhites.rawName), elsewhere("b", eggWhites.rawName)],
	);
	const retype = (current: typeof twice, id: number, name: string) =>
		setItemProduct(current, id, {
			name,
			category: "DAIRY",
			subcategory: "Eggs",
		});

	it("offers, but changes nothing until it is ticked", () => {
		const edited = retype(twice, firstId, "Liquid Egg Whites");
		expect(changesElsewhere(twice, edited, sameItems)).toEqual({
			offers: new Map([[firstId, 2]]),
			notes: new Map([[firstId, "2 other receipts not changed"]]),
			positions: [],
		});
	});

	it("sends the item's place on the receipt as it is now", () => {
		let edited = retype(twice, firstId, "Liquid Egg Whites");
		edited = setChangeElsewhere(edited, firstId, true);
		expect(changesElsewhere(twice, edited, sameItems).positions).toEqual([1]);
		edited = removeItem(edited, milkId);
		expect(changesElsewhere(twice, edited, sameItems).positions).toEqual([0]);
	});

	it("drops a tick once the change it was for is undone", () => {
		let edited = retype(twice, firstId, "Liquid Egg Whites");
		edited = setChangeElsewhere(edited, firstId, true);
		edited = retype(edited, firstId, eggWhites.productType);
		expect(changesElsewhere(twice, edited, sameItems)).toEqual({
			offers: new Map(),
			notes: new Map(),
			positions: [],
		});
	});

	it("gives one answer for an item that is on the receipt twice", () => {
		let edited = retype(twice, firstId, "Liquid Egg Whites");
		edited = retype(edited, secondId, "Egg Whites");
		edited = setChangeElsewhere(edited, firstId, true);
		const oneTicked = changesElsewhere(twice, edited, sameItems);
		expect([...oneTicked.offers.keys()]).toEqual([firstId, secondId]);
		expect(oneTicked.notes).toEqual(
			new Map([[firstId, "also in 2 other receipts"]]),
		);
		expect(oneTicked.positions).toEqual([1]);

		edited = setChangeElsewhere(edited, secondId, true);
		const bothTicked = changesElsewhere(twice, edited, sameItems);
		expect(bothTicked.notes).toEqual(
			new Map([[secondId, "also in 2 other receipts"]]),
		);
		expect(bothTicked.positions).toEqual([2]);
	});
});
