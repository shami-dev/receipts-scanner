import { describe, expect, it } from "vitest";
import { formatDeposit, splitDepositLines } from "~/lib/receipt-deposits";

describe("splitDepositLines", () => {
	it("keeps the items in order and sums the deposit lines, signed", () => {
		const { items, depositCents } = splitDepositLines([
			{ rawName: "Água", totalPriceCents: 89 },
			{ rawName: "DEPOSITO", totalPriceCents: 30, isDeposit: true as const },
			{ rawName: "Pão", totalPriceCents: 120 },
			{
				rawName: "VALE REEMBOLSO DEPOSITOS",
				totalPriceCents: -10,
				isDeposit: true as const,
			},
		]);
		expect(items.map((line) => line.rawName)).toEqual(["Água", "Pão"]);
		expect(depositCents).toBe(20);
	});

	it("returns 0 for a receipt with no deposit", () => {
		expect(splitDepositLines([{ totalPriceCents: 100 }]).depositCents).toBe(0);
	});
});

describe("formatDeposit", () => {
	it("always prints the sign", () => {
		expect(formatDeposit(30, "EUR")).toBe("+€0.30");
		expect(formatDeposit(-10, "EUR")).toBe("−€0.10");
	});
});
