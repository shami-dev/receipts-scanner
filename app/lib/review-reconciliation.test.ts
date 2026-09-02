import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	createReceiptDraft,
	updateItemPriceInput,
	updateTotalPaidInput,
} from "~/lib/receipt-draft";
import { reconcileDraft } from "~/lib/review-reconciliation";

function item(
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem {
	return {
		rawName: "Item",
		category: "OTHER",
		subcategory: "Miscellaneous",
		productType: "thing",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 100,
		grossPriceCents: 100,
		discountCents: 0,
		totalPriceCents: 100,
		taxClass: "A",
		taxRatePercent: 23,
		pantryRelevant: true,
		...overrides,
	};
}

function extracted(
	overrides: Partial<ExtractedReceipt["receipt"]> = {},
): ExtractedReceipt {
	return {
		store: { name: "Rewe", address: "Hauptstr. 1" },
		receipt: {
			transactionDate: "2026-03-15T12:00:00.000Z",
			totalPaidCents: 200,
			currency: "EUR",
			receiptKind: "grocery",
			pantryRelevant: true,
			items: [item({ totalPriceCents: 100 }), item({ totalPriceCents: 100 })],
			...overrides,
		},
	};
}

const draft = (r: ExtractedReceipt) => createReceiptDraft(r);

describe("reconcileDraft", () => {
	it("matches when the lines equal the total paid", () => {
		const result = reconcileDraft(draft(extracted()));
		expect(result).toEqual({
			linesTotalCents: 200,
			matches: true,
			gapCents: 0,
		});
	});

	it("reports a positive gap when a line looks missing", () => {
		const result = reconcileDraft(draft(extracted({ totalPaidCents: 320 })));
		expect(result.matches).toBe(false);
		expect(result.linesTotalCents).toBe(200);
		expect(result.gapCents).toBe(120);
	});

	it("reports a negative gap when the lines overshoot the total", () => {
		const result = reconcileDraft(draft(extracted({ totalPaidCents: 150 })));
		expect(result.matches).toBe(false);
		expect(result.gapCents).toBe(-50);
	});

	it("stays within the half-cent-per-weighed-line rounding tolerance", () => {
		const result = reconcileDraft(
			draft(
				extracted({
					totalPaidCents: 201,
					items: [
						item({ totalPriceCents: 100, unit: "kg" }),
						item({ totalPriceCents: 100 }),
					],
				}),
			),
		);
		expect(result.matches).toBe(true);
		expect(result.gapCents).toBe(1);
	});

	it("nets a basket-level discount out of the line total", () => {
		const result = reconcileDraft(
			draft(extracted({ totalPaidCents: 180, basketDiscountCents: 20 })),
		);
		expect(result).toEqual({
			linesTotalCents: 180,
			matches: true,
			gapCents: 0,
		});
	});

	it("keeps a negative gap when a basket discount is present", () => {
		const result = reconcileDraft(
			draft(extracted({ totalPaidCents: 150, basketDiscountCents: 20 })),
		);
		expect(result.matches).toBe(false);
		expect(result.linesTotalCents).toBe(180);
		expect(result.gapCents).toBe(-30);
	});

	it("handles a single-line receipt", () => {
		const result = reconcileDraft(
			draft(
				extracted({
					totalPaidCents: 250,
					items: [item({ totalPriceCents: 100 })],
				}),
			),
		);
		expect(result.linesTotalCents).toBe(100);
		expect(result.gapCents).toBe(150);
	});

	it("treats a cleared total field as zero cents", () => {
		// A blank total parses to 0; the route suppresses the cue in this state,
		// but the check itself still reports the gap honestly.
		const d = updateTotalPaidInput(draft(extracted()), "");
		const result = reconcileDraft(d);
		expect(result.matches).toBe(false);
		expect(result.gapCents).toBe(-200);
	});

	it("tracks an edit made after the draft was created", () => {
		let d = draft(extracted());
		expect(reconcileDraft(d).matches).toBe(true);

		// Drop the first line to 0.50 — 50 + 100 no longer meets the 2.00 total.
		d = updateItemPriceInput(d, d.items[0].id, "total", "0.50");

		const result = reconcileDraft(d);
		expect(result.matches).toBe(false);
		expect(result.linesTotalCents).toBe(150);
		expect(result.gapCents).toBe(50);
	});
});
