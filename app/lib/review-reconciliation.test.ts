import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	commitBasketDiscount,
	commitTotalPaid,
	createReceiptDraft,
	removeItem,
	removeItemDiscount,
	updateBasketDiscountInput,
	updateDepositInput,
	updateItemPriceInput,
	updateTotalPaidInput,
} from "~/lib/receipt-draft";
import { reconcileDraft, totalsStatus } from "~/lib/review-reconciliation";

function item(
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem {
	return {
		rawName: "Item",
		category: "OTHER",
		subcategory: "Other Food",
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
			discountCents: 0,
			depositCents: 0,
			matches: true,
			gapCents: 0,
		});
	});

	it("counts deposits towards the total paid, not the items", () => {
		const result = reconcileDraft(
			draft(extracted({ totalPaidCents: 220, depositCents: 20 })),
		);
		expect(result).toEqual({
			linesTotalCents: 200,
			discountCents: 0,
			depositCents: 20,
			matches: true,
			gapCents: 0,
		});
	});

	it("nets a refund voucher larger than the charges off the total", () => {
		const result = reconcileDraft(
			draft(extracted({ totalPaidCents: 190, depositCents: -10 })),
		);
		expect(result.matches).toBe(true);
	});

	it("reports a gap a missing deposit leaves", () => {
		const result = reconcileDraft(draft(extracted({ totalPaidCents: 230 })));
		expect(result.matches).toBe(false);
		expect(result.gapCents).toBe(30);
		const fixed = reconcileDraft(
			updateDepositInput(draft(extracted({ totalPaidCents: 230 })), "0.30"),
		);
		expect(fixed.matches).toBe(true);
		expect(fixed.gapCents).toBe(0);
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
			discountCents: 20,
			depositCents: 0,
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

	it("does not flag a gap fully explained by a line the reviewer removed", () => {
		// Two 100-cent lines against a 200 total; removing one leaves the lines
		// short by exactly what was removed — a self-caused, not extracted, gap.
		let d = draft(extracted());
		d = removeItem(d, d.items[0].id);

		const result = reconcileDraft(d);
		expect(result.linesTotalCents).toBe(100);
		expect(result.matches).toBe(true);
		expect(result.gapCents).toBe(0);
	});

	it("still flags a real mismatch left over after a removal explains part of it, reporting only the residual", () => {
		let d = draft(extracted());
		d = removeItem(d, d.items[0].id);
		// An unrelated 30-cent error on the remaining line, on top of the removal.
		d = updateItemPriceInput(d, d.items[0].id, "total", "0.70");

		const result = reconcileDraft(d);
		expect(result.matches).toBe(false);
		// Not the full 130-cent raw gap (200 - 70) — the 100 already explained
		// by the removal is netted out, leaving only the genuine 30-cent error.
		expect(result.gapCents).toBe(30);
	});

	it("adds up a free item: Items minus Discounts is the net line total", () => {
		// 6.80 + 1.20 − 1.20 = 6.80: a bought item and a second one given free.
		const result = reconcileDraft(
			draft(
				extracted({
					totalPaidCents: 680,
					items: [
						item({ grossPriceCents: 680, totalPriceCents: 680 }),
						item({
							grossPriceCents: 120,
							discountCents: 120,
							totalPriceCents: 0,
						}),
					],
				}),
			),
		);
		expect(result.linesTotalCents).toBe(680);
		expect(result.discountCents).toBe(120);
		expect(result.linesTotalCents + result.discountCents).toBe(800);
		expect(result.matches).toBe(true);
	});

	it("counts line and basket discounts together, and never a negative one", () => {
		const result = reconcileDraft(
			draft(
				extracted({
					totalPaidCents: 120,
					basketDiscountCents: 20,
					items: [
						item({
							grossPriceCents: 100,
							discountCents: 40,
							totalPriceCents: 60,
						}),
						item({ discountCents: -5, totalPriceCents: 80 }),
					],
				}),
			),
		);
		expect(result.linesTotalCents).toBe(120);
		expect(result.discountCents).toBe(60);
	});

	it("keeps Items minus Discounts equal to the net lines with a negative basket discount", () => {
		const result = reconcileDraft(
			draft(extracted({ totalPaidCents: 220, basketDiscountCents: -20 })),
		);
		expect(result.linesTotalCents).toBe(220);
		expect(result.discountCents).toBe(0);
		expect(result.matches).toBe(true);
	});

	it("keeps a line's discount when its total is edited", () => {
		let d = draft(
			extracted({
				totalPaidCents: 160,
				items: [
					item({
						grossPriceCents: 100,
						discountCents: 40,
						totalPriceCents: 60,
					}),
					item(),
				],
			}),
		);
		d = updateItemPriceInput(d, d.items[0].id, "total", "0.50");

		const result = reconcileDraft(d);
		expect(result.discountCents).toBe(40);
		expect(result.linesTotalCents).toBe(150);
	});

	it("clears the removal's effect once the reviewer hand-edits the total", () => {
		// Removing a line and then typing a total that already accounts for it
		// must not double-subtract the removed amount.
		let d = draft(extracted());
		d = removeItem(d, d.items[0].id);
		d = commitTotalPaid(updateTotalPaidInput(d, "1.00"));

		const result = reconcileDraft(d);
		expect(result.linesTotalCents).toBe(100);
		expect(result.matches).toBe(true);
	});
});

describe("a receipt paid with store-card balance", () => {
	// Continente: water 0,89 with a reported-only POUPANCA 0,44 under it, a
	// 0,10 deposit, and the 0,99 subtotal paid from card balance. The scan
	// read the balance as a receipt discount and TOTAL A PAGAR 0,00 as the
	// total.
	const misread = extracted({
		totalPaidCents: 0,
		basketDiscountCents: 99,
		depositCents: 10,
		items: [
			item({
				unitPriceCents: 89,
				grossPriceCents: 89,
				discountCents: 44,
				totalPriceCents: 45,
			}),
		],
	});

	it("doesn't add up as scanned", () => {
		const result = reconcileDraft(draft(misread));
		expect(result.discountCents).toBe(143);
		expect(result.matches).toBe(false);
	});

	it("adds up once both discounts are cleared and the total corrected", () => {
		let corrected = draft(misread);
		corrected = commitBasketDiscount(updateBasketDiscountInput(corrected, ""));
		corrected = removeItemDiscount(corrected, 0);
		corrected = commitTotalPaid(updateTotalPaidInput(corrected, "0.99"));
		const result = reconcileDraft(corrected);
		expect(result).toMatchObject({
			linesTotalCents: 89,
			discountCents: 0,
			depositCents: 10,
			matches: true,
			gapCents: 0,
		});
	});
});

describe("totalsStatus", () => {
	const matching = {
		linesTotalCents: 200,
		discountCents: 0,
		depositCents: 0,
		matches: true,
		gapCents: 0,
	};
	const short = {
		linesTotalCents: 200,
		discountCents: 0,
		depositCents: 0,
		matches: false,
		gapCents: 120,
	};

	it("reports a match even before a total is typed", () => {
		expect(
			totalsStatus(matching, { totalEntered: false, dismissed: false }),
		).toEqual({ kind: "match" });
	});

	it("holds the verdict while the total field is blank", () => {
		expect(
			totalsStatus(short, { totalEntered: false, dismissed: false }),
		).toEqual({ kind: "no-total" });
	});

	it("reports an unresolved gap with its signed size", () => {
		expect(
			totalsStatus(short, { totalEntered: true, dismissed: false }),
		).toEqual({ kind: "gap", gapCents: 120 });
	});

	it("reports a gap the reviewer marked correct as dismissed", () => {
		expect(
			totalsStatus(short, { totalEntered: true, dismissed: true }),
		).toEqual({ kind: "dismissed", gapCents: 120 });
	});
});
