import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { purchaseDetails } from "./quantity-label";

const details = (overrides: Partial<ExtractedReceiptItem>) =>
	purchaseDetails(
		{
			rawName: "QUEIJO COTTAGE",
			category: "DAIRY",
			subcategory: "Cheese",
			productType: "Cheese",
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
		},
		"EUR",
	);

describe("purchaseDetails", () => {
	it("counts a line of several pieces, and says nothing for one", () => {
		expect(details({ quantity: 2 })).toEqual(["×2"]);
		expect(details({ quantity: 1 })).toEqual([]);
		expect(details({ quantity: null })).toEqual([]);
	});

	it("prints the weight or volume of a measured line", () => {
		expect(details({ quantity: 1.24, unit: "kg" })).toEqual(["1.24 kg"]);
		expect(details({ quantity: 1.5, unit: "l" })).toEqual(["1.5 l"]);
	});

	it("invents no amount when the receipt printed none", () => {
		expect(details({ quantity: null, unit: "kg" })).toEqual([]);
		expect(details({ quantity: null, unit: "l" })).toEqual([]);
	});

	it("gives the size in the name, and the price per litre", () => {
		const clara = { rawName: "CLARA LÍQUIDA 300 ML", totalPriceCents: 240 };
		expect(details(clara)).toEqual(["300 ml", "€8.00 per l"]);
		expect(details({ ...clara, quantity: 2, totalPriceCents: 480 })).toEqual([
			"2 × 300 ml",
			"€8.00 per l",
		]);
	});

	it("keeps a multipack's own count apart from how many were bought", () => {
		const agua = { rawName: "AGUA 6X1.5L", totalPriceCents: 600, quantity: 2 };
		expect(details(agua)).toEqual(["×2", "6 × 1.5 l", "€0.33 per l"]);
	});

	it("gives a typed size, and none once it was cleared", () => {
		expect(details({ packSize: "200 g" })).toEqual(["200 g", "€7.50 per kg"]);
		expect(details({ rawName: "QUEIJO 200G", packSize: "" })).toEqual([]);
	});
});
