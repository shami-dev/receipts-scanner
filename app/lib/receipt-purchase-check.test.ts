import { describe, expect, it } from "vitest";
import {
	NON_RECEIPT_MESSAGE,
	NonPurchaseError,
	shouldRefuseAsNonPurchase,
} from "./receipt-purchase-check";

describe("shouldRefuseAsNonPurchase", () => {
	it("refuses a non-purchase with nothing paid — the coupon / info-slip case", () => {
		expect(
			shouldRefuseAsNonPurchase({ isPurchase: false, totalPaidCents: 0 }),
		).toBe(true);
	});

	it("does not refuse a non-purchase that still has an amount paid", () => {
		// A Pass 2 misread on a genuine receipt: it reconciled to a real total,
		// so it goes to review with a dismissible cue rather than being lost.
		expect(
			shouldRefuseAsNonPurchase({ isPurchase: false, totalPaidCents: 1328 }),
		).toBe(false);
	});

	it("does not refuse a purchase, even a fully comped one with nothing paid", () => {
		expect(
			shouldRefuseAsNonPurchase({ isPurchase: true, totalPaidCents: 0 }),
		).toBe(false);
	});

	it("does not refuse an ordinary purchase", () => {
		expect(
			shouldRefuseAsNonPurchase({ isPurchase: true, totalPaidCents: 4999 }),
		).toBe(false);
	});
});

describe("NON_RECEIPT_MESSAGE", () => {
	it("is a non-empty user-facing string", () => {
		expect(NON_RECEIPT_MESSAGE.length).toBeGreaterThan(0);
	});
});

describe("NonPurchaseError", () => {
	// What makes the refusal recognisable at ingest without reading its text,
	// which is what frees the copy above to change.
	it("is an Error carrying the user-facing message", () => {
		const error = new NonPurchaseError();

		expect(error).toBeInstanceOf(Error);
		expect(error).toBeInstanceOf(NonPurchaseError);
		expect(error.message).toBe(NON_RECEIPT_MESSAGE);
	});
});
