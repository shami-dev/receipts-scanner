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
