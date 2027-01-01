import { describe, expect, it } from "vitest";
import { mapOpenAiReceipt, type OpenAiReceipt } from "./openai-schema";

function rawReceipt(overrides: Partial<OpenAiReceipt> = {}): OpenAiReceipt {
	return {
		store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
		transactionDate: "2026-03-04T17:45:00",
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		totalPaidCents: 100,
		totalSavingsCents: null,
		loyaltySavingsCents: null,
		reportedSavingsCents: null,
		basketDiscountCents: null,
		cardBalanceUsedCents: null,
		amountDueCents: null,
		items: [
			{
				rawName: "PRODUTO ALFA",
				quantity: 1,
				unit: "pieces",
				unitPriceCents: 100,
				grossPriceCents: 100,
				discountCents: 0,
				totalPriceCents: 100,
				taxClass: "A",
				taxRatePercent: 23,
				storeSection: null,
				storeProductCode: null,
				ean: null,
				originalUnitPriceCents: null,
				loyaltyDiscountCents: null,
				discountPercent: null,
				lineKind: null,
				isDeposit: false,
			},
		],
		...overrides,
	};
}

describe("mapOpenAiReceipt", () => {
	it("maps an all-null-optionals response into a receipt with those keys absent", () => {
		const receipt = mapOpenAiReceipt(rawReceipt());
		expect(receipt.totalSavingsCents).toBeUndefined();
		expect(receipt.items[0].ean).toBeUndefined();
		expect(receipt.items[0].storeSection).toBeUndefined();
		expect(receipt.items[0].lineKind).toBeUndefined();
	});

	it("carries a present optional value through unchanged", () => {
		const receipt = mapOpenAiReceipt(
			rawReceipt({
				totalSavingsCents: 50,
				items: [
					{
						...rawReceipt().items[0],
						ean: "4006381333931",
						lineKind: "service",
					},
				],
			}),
		);
		expect(receipt.totalSavingsCents).toBe(50);
		expect(receipt.items[0].ean).toBe("4006381333931");
		expect(receipt.items[0].lineKind).toBe("service");
	});

	it("carries spent card balance through, and leaves it absent when null", () => {
		expect(
			mapOpenAiReceipt(rawReceipt({ cardBalanceUsedCents: 80 }))
				.cardBalanceUsedCents,
		).toBe(80);
		expect(mapOpenAiReceipt(rawReceipt()).cardBalanceUsedCents).toBeUndefined();
	});

	it("carries the printed total to pay through, 0 included", () => {
		expect(
			mapOpenAiReceipt(rawReceipt({ amountDueCents: 0 })).amountDueCents,
		).toBe(0);
		expect(mapOpenAiReceipt(rawReceipt()).amountDueCents).toBeUndefined();
	});

	it("preserves required nullable fields (quantity, unitPriceCents) as null rather than dropping them", () => {
		const receipt = mapOpenAiReceipt(
			rawReceipt({
				items: [
					{ ...rawReceipt().items[0], quantity: null, unitPriceCents: null },
				],
			}),
		);
		expect(receipt.items[0].quantity).toBeNull();
		expect(receipt.items[0].unitPriceCents).toBeNull();
	});

	it("keeps a deposit line's yes, and drops the no every other line carries", () => {
		const deposit = {
			...rawReceipt().items[0],
			rawName: "VALE REEMBOLSO DEPOSITOS",
			grossPriceCents: -10,
			totalPriceCents: -10,
			lineKind: "deposit",
			isDeposit: true,
		};
		const receipt = mapOpenAiReceipt(
			rawReceipt({ items: [rawReceipt().items[0], deposit] }),
		);
		expect(receipt.items[0].isDeposit).toBeUndefined();
		expect(receipt.items[1].isDeposit).toBe(true);
		expect(receipt.items[1].lineKind).toBe("deposit");
	});

	it("accepts a line sold by the litre", () => {
		const receipt = mapOpenAiReceipt(
			rawReceipt({
				items: [{ ...rawReceipt().items[0], quantity: 1.5, unit: "l" }],
			}),
		);
		expect(receipt.items[0].unit).toBe("l");
	});

	it("throws a ZodError when the wire schema is violated (e.g. a bad date shape)", () => {
		expect(() =>
			mapOpenAiReceipt(rawReceipt({ transactionDate: "not-a-date" })),
		).toThrow();
	});

	it("throws when the model invents an unknown key (strict schema)", () => {
		const withExtra = { ...rawReceipt(), extraField: "surprise" };
		expect(() => mapOpenAiReceipt(withExtra)).toThrow();
	});

	it("round-trips the canonical schema's own invariant: gross - discount == total is not enforced here but values pass through faithfully", () => {
		const receipt = mapOpenAiReceipt(
			rawReceipt({
				items: [
					{
						...rawReceipt().items[0],
						grossPriceCents: 300,
						discountCents: 50,
						totalPriceCents: 250,
					},
				],
			}),
		);
		expect(receipt.items[0].grossPriceCents).toBe(300);
		expect(receipt.items[0].discountCents).toBe(50);
		expect(receipt.items[0].totalPriceCents).toBe(250);
	});
});
