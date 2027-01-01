import { beforeEach, describe, expect, it, vi } from "vitest";

const parse = vi.hoisted(() => vi.fn());
vi.mock("openai", () => ({
	default: class {
		responses = { parse };
	},
}));

import { extractReceiptFromFile } from "./openai.server";

const line = (rawName: string, cents: number, discountCents = 0) => ({
	rawName,
	quantity: 1,
	unit: "pieces",
	unitPriceCents: cents,
	grossPriceCents: cents,
	discountCents,
	totalPriceCents: cents - discountCents,
	taxClass: "A",
	taxRatePercent: 6,
	storeSection: null,
	storeProductCode: null,
	ean: null,
	originalUnitPriceCents: null,
	loyaltyDiscountCents: null,
	discountPercent: null,
	lineKind: null,
	isDeposit: false,
});

/** A made-up receipt, misread twice over: a saving taken off again, and the total read after card balance. */
const MISREAD = {
	store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
	transactionDate: "2026-12-01T10:00:00",
	currency: "EUR",
	receiptKind: "grocery",
	pantryRelevant: true,
	totalPaidCents: 520,
	totalSavingsCents: 120,
	loyaltySavingsCents: null,
	reportedSavingsCents: null,
	basketDiscountCents: null,
	cardBalanceUsedCents: 80,
	amountDueCents: 520,
	items: [line("TAMARAS", 400, 120), line("SOPA", 200)],
};

const answer = (output_parsed: unknown) => ({ output: [], output_parsed });

describe("extractReceiptFromFile", () => {
	beforeEach(() => {
		vi.stubEnv("OPENAI_API_KEY", "test");
		parse.mockReset();
		parse.mockResolvedValueOnce(answer(MISREAD)).mockResolvedValueOnce(
			answer({
				isPurchase: true,
				items: MISREAD.items.map(() => ({
					product: "Olives",
					suggestedName: "",
					suggestedSubcategory: "",
				})),
			}),
		);
		return () => vi.unstubAllEnvs();
	});

	it("hands review the settled receipt and records the model's own answer", async () => {
		const [{ extracted, record }] = await extractReceiptFromFile(
			[
				{
					filename: "a.pdf",
					data: Buffer.from(""),
					mimeType: "application/pdf",
				},
			],
			"user",
		);

		expect(extracted.receipt.totalPaidCents).toBe(520);
		expect(extracted.receipt.basketDiscountCents).toBe(80);
		expect(extracted.receipt.items.map((i) => i.totalPriceCents)).toEqual([
			400, 200,
		]);
		expect(extracted.receipt.reconciliation).toEqual({
			ok: true,
			failures: [],
		});
		expect(record.extractionOutput).toEqual(MISREAD);
	});
});
