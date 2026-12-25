import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	isLastPackSize,
	linePackSize,
	packSizeInput,
	storedPackSize,
} from "~/lib/pack-size";
import {
	commitItemPackSize,
	createReceiptDraft,
	draftMatchesExtraction,
	updateItemField,
	updateItemPackSizeInput,
	updateStore,
} from "~/lib/receipt-draft";
import {
	type TypedPackSize,
	withRememberedPackSizes,
} from "~/lib/remembered-pack-sizes";

const COTTAGE = "QUEIJO COTTAGE";
const PASTA = "MASSA ESPIRAIS";

function item(
	rawName: string,
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem {
	return {
		rawName,
		category: "PANTRY",
		subcategory: "Pasta, Rice & Grains",
		productType: "Pasta",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: null,
		grossPriceCents: 150,
		discountCents: 0,
		totalPriceCents: 150,
		taxClass: "A",
		taxRatePercent: 6,
		pantryRelevant: true,
		...overrides,
	};
}
const cheese = { category: "DAIRY", subcategory: "Cheese" } as const;

const receiptOf = (
	items: ExtractedReceiptItem[],
	storeName = "LIDL PORTO",
) => ({
	store: { name: storeName, address: null },
	receipt: {
		transactionDate: "2026-12-20T12:00:00.000Z",
		totalPaidCents: 150,
		currency: "EUR",
		items,
	},
});

const typed = (overrides: Partial<TypedPackSize> = {}): TypedPackSize => ({
	productName: PASTA,
	storeName: "LIDL",
	storeAddress: null,
	packSize: "500 g",
	quantity: 1,
	grossPriceCents: 150,
	...overrides,
});

/** The first item once remembered sizes are on it. */
const remembered = (
	line: ExtractedReceiptItem,
	rows: TypedPackSize[],
	storeName?: string,
) =>
	withRememberedPackSizes(receiptOf([line], storeName), rows).receipt.items[0];

describe("withRememberedPackSizes", () => {
	it("fills in what was typed last time, and stores it on this purchase", () => {
		const line = remembered(item(PASTA), [typed()]);
		expect(packSizeInput(line)).toBe("500 g");
		expect(linePackSize(line)?.label).toBe("500 g");
		expect(isLastPackSize(line)).toBe(true);
		expect(storedPackSize(line)).toBe("500 g");
	});

	it("knows the product by its name, however it is spelled, at the same chain", () => {
		const spelled = remembered(item("massa  espirais"), [typed()]);
		expect(packSizeInput(spelled)).toBe("500 g");
		const elsewhere = remembered(item(PASTA), [typed()], "MERCADONA");
		expect(packSizeInput(elsewhere)).toBe("");
		const other = remembered(item("MASSA COTOVELOS"), [typed()]);
		expect(packSizeInput(other)).toBe("");
	});

	it("matches a store the chain list doesn't know by its own name", () => {
		const rows = [typed({ storeName: "MERCEARIA AÇAFRÃO" })];
		expect(
			packSizeInput(remembered(item(PASTA), rows, "Mercearia Acafrao")),
		).toBe("500 g");
	});

	it("goes by the latest answer, a cleared one included", () => {
		const latest = [typed({ packSize: "450 g" }), typed()];
		expect(packSizeInput(remembered(item(PASTA), latest))).toBe("450 g");
		const cleared = [typed({ packSize: "" }), typed()];
		const line = remembered(item(PASTA), cleared);
		expect(packSizeInput(line)).toBe("");
		expect(isLastPackSize(line)).toBe(false);
		// Kept on this purchase too, in case the one it came from is deleted.
		expect(storedPackSize(line)).toBe("");
	});

	it("keeps a correction to the size a name gives", () => {
		const named = "MASSA ESPIRAIS 500G";
		const rows = [typed({ productName: named, packSize: "450 g" })];
		expect(packSizeInput(remembered(item(named), rows))).toBe("450 g");
	});

	it("fills in food packed by weight only at the same price per pack", () => {
		const rows = [
			typed({
				productName: COTTAGE,
				packSize: "180 g",
				quantity: 2,
				grossPriceCents: 300,
			}),
		];
		expect(packSizeInput(remembered(item(COTTAGE, cheese), rows))).toBe(
			"180 g",
		);
		const dearer = item(COTTAGE, { ...cheese, grossPriceCents: 199 });
		expect(packSizeInput(remembered(dearer, rows))).toBe("");
		const unknown = [{ ...rows[0], grossPriceCents: null }];
		expect(packSizeInput(remembered(item(COTTAGE, cheese), unknown))).toBe("");
	});

	it("leaves alone what takes no size", () => {
		for (const overrides of [
			{ unit: "kg" as const },
			{ category: "OTHER" as const, subcategory: "Not Food" },
		]) {
			const line = remembered(item(PASTA, overrides), [typed()]);
			expect(line.knownPackSize).toBeUndefined();
			expect(storedPackSize(line)).toBeNull();
		}
	});
});

describe("reviewing an item with last time's size", () => {
	const start = () =>
		withRememberedPackSizes(receiptOf([item(PASTA)]), [typed()]);
	const type = (draft: ReturnType<typeof createReceiptDraft>, size: string) =>
		commitItemPackSize(updateItemPackSizeInput(draft, 0, size), 0);

	it("counts as untouched until something is changed", () => {
		const draft = commitItemPackSize(createReceiptDraft(start()), 0);
		expect(draftMatchesExtraction(draft, start())).toBe(true);
		expect(draftMatchesExtraction(type(draft, "1 kg"), start())).toBe(false);
	});

	it("takes a different size, or none, for this purchase and the next", () => {
		const bigger = type(createReceiptDraft(start()), "1kg").items[0].item;
		expect(packSizeInput(bigger)).toBe("1 kg");
		expect(isLastPackSize(bigger)).toBe(false);
		expect(storedPackSize(bigger)).toBe("1 kg");

		const cleared = type(createReceiptDraft(start()), "").items[0].item;
		expect(linePackSize(cleared)).toBeNull();
		// Stored as cleared: `null` would let the old size come back next time.
		expect(storedPackSize(cleared)).toBe("");
	});

	it("stores a return to the size in the name, so the correction ends there", () => {
		const named = "MASSA ESPIRAIS 500G";
		const line = remembered(item(named), [
			typed({ productName: named, packSize: "450 g" }),
		]);
		expect(storedPackSize({ ...line, packSize: "500 g" })).toBe("500 g");
	});

	it("puts the size aside while the receipt names another chain", () => {
		const draft = createReceiptDraft(start());
		const elsewhere = updateStore(draft, "name", "MERCADONA");
		expect(packSizeInput(elsewhere.items[0].item)).toBe("");
		expect(storedPackSize(elsewhere.items[0].item)).toBeNull();
		const branch = updateStore(elsewhere, "name", "Lidl Gaia");
		expect(packSizeInput(branch.items[0].item)).toBe("500 g");
		const back = updateStore(branch, "name", "LIDL PORTO");
		expect(draftMatchesExtraction(back, start())).toBe(true);
	});

	it("lets go of the size when the name turns out to be another product", () => {
		const draft = createReceiptDraft(start());
		const renamed = updateItemField(draft, 0, "rawName", "ARROZ 1KG");
		expect(packSizeInput(renamed.items[0].item)).toBe("1 kg");
		expect(storedPackSize(renamed.items[0].item)).toBeNull();
		const back = updateItemField(renamed, 0, "rawName", PASTA);
		expect(packSizeInput(back.items[0].item)).toBe("500 g");
	});
});

describe("editing a saved item's own size", () => {
	const saved = (rawName: string, size: string) =>
		item(rawName, { knownPackSize: { size } });
	const blur = (line: ExtractedReceiptItem) =>
		commitItemPackSize(createReceiptDraft(receiptOf([line])), 0).items[0].item;

	it.each([
		["typed", PASTA, "500 g"],
		["cleared, on a name with no size", PASTA, ""],
		["set back to the one in the name", "MASSA ESPIRAIS 500G", "500 g"],
	])("keeps one that was %s", (_, rawName, size) => {
		const line = saved(rawName, size);
		expect(storedPackSize(line)).toBe(size);
		expect(storedPackSize(blur(line))).toBe(size);
		expect(isLastPackSize(line)).toBe(false);
		// It is this item's own, so fixing the name doesn't lose it.
		expect(storedPackSize({ ...line, rawName: "ESPIRAIS 1KG" })).toBe(size);
	});
});
