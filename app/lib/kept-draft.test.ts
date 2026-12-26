import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	dropAllKeptDrafts,
	dropKeptDraft,
	keepDraft,
	readKeptDraft,
} from "~/lib/kept-draft";
import {
	addItem,
	createReceiptDraft,
	updateItemPriceInput,
} from "~/lib/receipt-draft";
import { parseReceiptDraft } from "~/lib/receipt-draft-schema";

function fakeStorage() {
	const entries = new Map<string, string>();
	return {
		get length() {
			return entries.size;
		},
		key: (index: number) => [...entries.keys()][index] ?? null,
		getItem: (key: string) => entries.get(key) ?? null,
		setItem: (key: string, value: string) => void entries.set(key, value),
		removeItem: (key: string) => void entries.delete(key),
	};
}

/** Mid-edit: a price half typed and a hand-added item still blank. */
const DRAFT = updateItemPriceInput(
	addItem(
		createReceiptDraft({
			store: { name: "CONTINENTE", address: null },
			receipt: {
				transactionDate: "2026-10-22T18:04:00",
				totalPaidCents: 189,
				currency: "EUR",
				items: [
					{
						rawName: "MASSA NINHOS",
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
				],
			},
		}),
	),
	0,
	"total",
	"1.",
);

describe("kept drafts", () => {
	beforeEach(() => {
		vi.stubGlobal("sessionStorage", fakeStorage());
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("brings back an unfinished draft unchanged", () => {
		keepDraft("review:a", "v1", DRAFT);
		expect(readKeptDraft("review:a", "v1", parseReceiptDraft)).toEqual(DRAFT);
	});

	it("keeps receipts apart", () => {
		keepDraft("review:a", "v1", DRAFT);
		expect(readKeptDraft("review:b", "v1", parseReceiptDraft)).toBeNull();
	});

	it("doesn't put edits back over a newer version of the receipt", () => {
		keepDraft("saved:a", "v1", DRAFT);
		expect(readKeptDraft("saved:a", "v2", parseReceiptDraft)).toBeNull();
	});

	it("ignores an entry that isn't a draft any more", () => {
		sessionStorage.setItem(
			"receipt-draft:review:a",
			JSON.stringify({ basis: "v1", draft: { store: "old shape" } }),
		);
		expect(readKeptDraft("review:a", "v1", parseReceiptDraft)).toBeNull();
	});

	it("forgets one draft, or all of them and nothing else", () => {
		keepDraft("review:a", "v1", DRAFT);
		keepDraft("review:b", "v1", DRAFT);
		keepDraft("saved:c", "v1", DRAFT);
		sessionStorage.setItem("something-else", "1");

		dropKeptDraft("review:a");
		expect(readKeptDraft("review:a", "v1", parseReceiptDraft)).toBeNull();
		expect(readKeptDraft("review:b", "v1", parseReceiptDraft)).not.toBeNull();

		dropAllKeptDrafts();
		expect(sessionStorage.length).toBe(1);
		expect(sessionStorage.getItem("something-else")).toBe("1");
	});

	it("never throws when the browser refuses storage", () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		vi.stubGlobal("sessionStorage", {
			getItem: () => {
				throw new Error("SecurityError");
			},
			setItem: () => {
				throw new Error("QuotaExceededError");
			},
		});
		expect(() => keepDraft("review:a", "v1", DRAFT)).not.toThrow();
		expect(readKeptDraft("review:a", "v1", parseReceiptDraft)).toBeNull();
	});
});
