import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import { isWritableReceiptEdit } from "~/lib/receipt-write-validation";

function makeItem(
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem {
	return {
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
		...overrides,
	};
}

function makeExtracted(
	overrides: Partial<ExtractedReceipt["receipt"]> = {},
): ExtractedReceipt {
	return {
		store: { name: "Rewe", address: "Hauptstr. 1" },
		receipt: {
			transactionDate: "2026-03-15T12:00:00.000Z",
			totalPaidCents: 398,
			currency: "EUR",
			items: [makeItem()],
			...overrides,
		},
	};
}

/**
 * Casts a plain object built to a shape the type system rules out — this
 * suite's way of standing in for the untyped `JSON.parse` payload the real
 * action actually receives. One helper per target shape, so the cast lands
 * exactly where a malformed value is being substituted in, not on the whole
 * receipt.
 */
function asExtracted(value: object): ExtractedReceipt {
	return value as ExtractedReceipt;
}
function asStore(value: object): ExtractedReceipt["store"] {
	return value as ExtractedReceipt["store"];
}
function asItem(value: object): ExtractedReceiptItem {
	return value as ExtractedReceiptItem;
}

describe("isWritableReceiptEdit", () => {
	it("accepts a well-formed receipt", () => {
		expect(isWritableReceiptEdit(makeExtracted())).toBe(true);
	});

	it("accepts a null store address and nullable item fields", () => {
		const extracted = makeExtracted();
		extracted.store.address = null;
		extracted.receipt.items[0].quantity = null;
		extracted.receipt.items[0].unitPriceCents = null;
		expect(isWritableReceiptEdit(extracted)).toBe(true);
	});

	it("rejects a blank store name", () => {
		const extracted = makeExtracted();
		extracted.store.name = "   ";
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("accepts a signed whole-cent deposit and refuses a fractional one", () => {
		expect(isWritableReceiptEdit(makeExtracted({ depositCents: -10 }))).toBe(
			true,
		);
		expect(isWritableReceiptEdit(makeExtracted({ depositCents: 0.5 }))).toBe(
			false,
		);
	});

	it("rejects a deposit sent as a line", () => {
		const extracted = makeExtracted({
			items: [makeItem(), makeItem({ rawName: "DEPOSITO", isDeposit: true })],
		});
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a negative total", () => {
		const extracted = makeExtracted({ totalPaidCents: -1 });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a non-integer total", () => {
		const extracted = makeExtracted({ totalPaidCents: 3.98 });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects an empty items array", () => {
		const extracted = makeExtracted({ items: [] });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a non-array items field", () => {
		const base = makeExtracted();
		const extracted = asExtracted({
			...base,
			receipt: { ...base.receipt, items: null },
		});
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects an unparseable transaction date", () => {
		const extracted = makeExtracted({ transactionDate: "not-a-date" });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a missing store", () => {
		const extracted = asExtracted({ ...makeExtracted(), store: undefined });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a missing receipt", () => {
		const extracted = asExtracted({ ...makeExtracted(), receipt: undefined });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a non-string store address", () => {
		const extracted = makeExtracted();
		extracted.store = asStore({ ...extracted.store, address: 42 });
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it.each([
		"rawName",
		"subcategory",
		"productType",
	] as const)("rejects a non-string item.%s", (field) => {
		const extracted = makeExtracted();
		extracted.receipt.items[0] = asItem({
			...extracted.receipt.items[0],
			[field]: 42,
		});
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a category id outside the taxonomy — the case that would mint a global category row", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[0] = asItem({
			...extracted.receipt.items[0],
			category: "MADE_UP",
		});
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("accepts a size that reads, a cleared one, and none", () => {
		for (const packSize of ["500 g", "6 × 1.5 l", "", undefined]) {
			const items = [makeItem({ packSize })];
			expect(isWritableReceiptEdit(makeExtracted({ items }))).toBe(true);
		}
	});

	it("rejects a size that doesn't read, unless the line takes none", () => {
		const items = [makeItem({ packSize: "a big one" })];
		expect(isWritableReceiptEdit(makeExtracted({ items }))).toBe(false);
		const notFood = [
			makeItem({
				packSize: "a big one",
				category: "OTHER",
				subcategory: "Not Food",
			}),
		];
		expect(isWritableReceiptEdit(makeExtracted({ items: notFood }))).toBe(true);
		const wrongType = [asItem({ ...makeItem(), packSize: 500 })];
		expect(isWritableReceiptEdit(makeExtracted({ items: wrongType }))).toBe(
			false,
		);
	});

	it("accepts a size on record only if it reads", () => {
		const withKnown = (knownPackSize: unknown) =>
			isWritableReceiptEdit(
				makeExtracted({ items: [asItem({ ...makeItem(), knownPackSize })] }),
			);
		const lastTime = { productKey: "MASSA", chainKey: "LIDL" };
		expect(withKnown({ size: "500 g" })).toBe(true);
		expect(withKnown({ size: "500 g", lastTime })).toBe(true);
		expect(withKnown({ size: "", lastTime })).toBe(true);
		expect(withKnown({ size: "a big one", lastTime })).toBe(false);
		expect(withKnown({ size: "500 g", lastTime: {} })).toBe(false);
		expect(withKnown({ size: "500 g", lastTime: null })).toBe(false);
		expect(withKnown("500 g")).toBe(false);
		expect(withKnown(null)).toBe(false);
	});

	it("rejects a non-finite quantity", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[0].quantity = Number.POSITIVE_INFINITY;
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it("rejects a negative quantity", () => {
		const extracted = makeExtracted();
		extracted.receipt.items[0].quantity = -1;
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});

	it.each([
		"unitPriceCents",
		"grossPriceCents",
		"discountCents",
		"totalPriceCents",
	] as const)("rejects a non-integer item.%s", (field) => {
		const extracted = makeExtracted();
		extracted.receipt.items[0][field] = 1.5;
		expect(isWritableReceiptEdit(extracted)).toBe(false);
	});
});
