import { describe, expect, it } from "vitest";
import {
	type CanonicalLine,
	type CanonicalReceipt,
	toReconciliationReceipt,
} from "./extraction-schema";
import { chargedCents, settleReceipt } from "./receipt-settlement";
import { reconcileReceipt } from "./reconciliation";

/** A made-up line: its printed price, and what the reading took off it. */
function line(
	rawName: string,
	grossPriceCents: number,
	discountCents = 0,
	overrides: Partial<CanonicalLine> = {},
): CanonicalLine {
	return {
		rawName,
		quantity: 1,
		unit: "pieces",
		unitPriceCents: grossPriceCents,
		grossPriceCents,
		discountCents,
		totalPriceCents: grossPriceCents - discountCents,
		taxClass: "A",
		taxRatePercent: 6,
		...overrides,
	};
}

const deposit = (cents: number) =>
	line("VALOR DE DEPOSITO", cents, 0, {
		isDeposit: true,
		lineKind: "deposit",
	});

function receipt(
	totalPaidCents: number,
	items: CanonicalLine[],
	overrides: Partial<CanonicalReceipt> = {},
): CanonicalReceipt {
	return {
		store: { name: "LOJA SINTETICA", address: "Rua Ficticia 1" },
		transactionDate: "2026-12-01T10:00:00",
		currency: "EUR",
		receiptKind: "grocery",
		pantryRelevant: true,
		totalPaidCents,
		items,
		...overrides,
	};
}

/** The money a settled receipt ends up with: what is saved and charted. */
function money(settled: CanonicalReceipt) {
	return {
		total: settled.totalPaidCents,
		lines: settled.items.map((item) => item.totalPriceCents),
		discounts: settled.items.map((item) => item.discountCents),
		basket: settled.basketDiscountCents,
	};
}

const oracles = (settled: CanonicalReceipt) =>
	reconcileReceipt(toReconciliationReceipt(settled)).failures;

describe("settleReceipt: savings already inside the printed price", () => {
	it("puts back a saving that was taken off again", () => {
		// CHA 1,60 / POUPANCA 0,70 / TOTAL A PAGAR 1,60
		const settled = settleReceipt(
			receipt(160, [line("CHA", 160, 70)], { totalSavingsCents: 70 }),
		);
		expect(money(settled)).toEqual({
			total: 160,
			lines: [160],
			discounts: [0],
			basket: undefined,
		});
		expect(settled.reportedSavingsCents).toBe(70);
		expect(settled.totalSavingsCents).toBeUndefined();
		expect(oracles(settled)).toEqual([]);
	});

	it("does it for every line on a receipt with several", () => {
		const settled = settleReceipt(
			receipt(900, [
				line("QUEIJO", 400, 100),
				line("PAO", 200),
				line("PIZZA", 300, 50),
			]),
		);
		expect(money(settled).lines).toEqual([400, 200, 300]);
		expect(money(settled).discounts).toEqual([0, 0, 0]);
		expect(settled.reportedSavingsCents).toBe(150);
	});

	it("drops future card credit that was read as part of the discount", () => {
		// PEIXE 5,00 / DESCONTO DIRETO 0,40 / ACUMULA EM CARTAO 1,00
		const settled = settleReceipt(
			receipt(700, [
				line("PEIXE", 500, 140, { loyaltyDiscountCents: 100 }),
				line("BATATA", 200),
			]),
		);
		expect(money(settled).lines).toEqual([500, 200]);
		expect(settled.items[0]).not.toHaveProperty("loyaltyDiscountCents");
	});

	it("drops the savings summary read as a discount on the whole receipt", () => {
		const settled = settleReceipt(
			receipt(500, [line("CAFE", 500)], { basketDiscountCents: 60 }),
		);
		expect(money(settled)).toEqual({
			total: 500,
			lines: [500],
			discounts: [0],
			basket: undefined,
		});
	});

	it("only files the savings total when the lines were already right", () => {
		const settled = settleReceipt(
			receipt(500, [line("CAFE", 500)], { totalSavingsCents: 60 }),
		);
		expect(money(settled).lines).toEqual([500]);
		expect(settled.reportedSavingsCents).toBe(60);
		expect(oracles(settled)).toEqual([]);
	});

	it("drops a card discount noted on a line with no discount", () => {
		const noted = line("CHA", 160, 0, { loyaltyDiscountCents: 70 });
		// Whether or not the receipt adds up: price history would chart 2,30.
		for (const total of [160, 999]) {
			const [item] = settleReceipt(receipt(total, [noted])).items;
			expect(item).not.toHaveProperty("loyaltyDiscountCents");
			expect(item.totalPriceCents).toBe(160);
		}
	});

	it("clears a saving noted beside a price it was never taken off", () => {
		const settled = settleReceipt(
			receipt(600, [
				line("TAMARAS", 400, 120, { totalPriceCents: 400 }),
				line("SOPA", 200),
			]),
		);
		expect(money(settled)).toMatchObject({
			total: 600,
			lines: [400, 200],
			discounts: [0, 0],
		});
		expect(settled.reportedSavingsCents).toBe(120);
	});

	it("keeps a printed unit price, and works out one read net of the saving", () => {
		const settled = settleReceipt(
			receipt(700, [
				line("MANTEIGA", 400, 50, { quantity: 2, unitPriceCents: 200 }),
				line("LEITE", 300, 60, { quantity: 2, unitPriceCents: 120 }),
			]),
		);
		expect(settled.items.map((item) => item.unitPriceCents)).toEqual([
			200, 150,
		]);
	});

	it("allows weighed lines their rounding, and leaves an unprinted unit price", () => {
		// 0,514 kg x 2,99 = 1,54; the till rounds the sum once, a cent off.
		const settled = settleReceipt(
			receipt(453, [
				line("PEPINO", 154, 30, {
					unit: "kg",
					quantity: 0.514,
					unitPriceCents: 299,
				}),
				line("BANANA", 100, 0, {
					unit: "kg",
					quantity: null,
					unitPriceCents: null,
				}),
				line("PAO", 200),
			]),
		);
		expect(money(settled).lines).toEqual([154, 100, 200]);
		expect(settled.items[0].unitPriceCents).toBe(299);
		expect(settled.items[1].unitPriceCents).toBeNull();
	});
});

describe("settleReceipt: card balance", () => {
	const balance = { cardBalanceUsedCents: 80, amountDueCents: 420 };
	/** PEIXE 5,00 / Desconto Cartao Utilizado 0,80 / TOTAL A PAGAR 4,20 */
	const spent = { total: 420, lines: [500], discounts: [0], basket: 80 };
	const fish = [line("PEIXE", 500)];

	it("is taken off a total that was read before it", () => {
		const settled = settleReceipt(receipt(500, fish, balance));
		expect(money(settled)).toEqual(spent);
		expect(oracles(settled)).toEqual([]);
	});

	it("leaves a total that was read after it", () => {
		const settled = settleReceipt(receipt(420, fish, balance));
		expect(money(settled)).toEqual(spent);
	});

	it("reads a balance given with a minus sign the same way", () => {
		const settled = settleReceipt(
			receipt(420, fish, { ...balance, cardBalanceUsedCents: -80 }),
		);
		expect(money(settled)).toEqual(spent);
	});

	it("is taken off once when it was filed as a discount as well", () => {
		for (const total of [420, 500]) {
			const settled = settleReceipt(
				receipt(total, fish, { ...balance, basketDiscountCents: 80 }),
			);
			expect(money(settled)).toEqual(spent);
		}
	});

	it("is taken off once when it was filed under an item as well", () => {
		for (const total of [420, 500]) {
			const settled = settleReceipt(
				receipt(total, [line("PEIXE", 500, 80)], balance),
			);
			expect(money(settled)).toEqual(spent);
		}
	});

	it("settles it together with a saving and a deposit", () => {
		const settled = settleReceipt(
			receipt(430, [line("AGUA", 100, 20), line("SOPA", 400), deposit(10)], {
				...balance,
				amountDueCents: 430,
			}),
		);
		expect(money(settled)).toEqual({
			total: 430,
			lines: [100, 400, 10],
			discounts: [0, 0, 0],
			basket: 80,
		});
	});

	it("handles a balance that covered everything", () => {
		const settled = settleReceipt(
			receipt(80, [line("AGUA", 70), deposit(10)], {
				...balance,
				amountDueCents: 0,
			}),
		);
		expect(money(settled)).toMatchObject({ total: 0, basket: 80 });
		// Which tells it from a coupon, where nothing was charged.
		expect(chargedCents(settled)).toBe(80);
	});

	it("keeps a real discount beside it", () => {
		const onItem = settleReceipt(
			receipt(320, [line("PEIXE", 500, 100)], {
				...balance,
				amountDueCents: 320,
			}),
		);
		expect(money(onItem)).toEqual({
			total: 320,
			lines: [400],
			discounts: [100],
			basket: 80,
		});
		const onReceipt = settleReceipt(
			receipt(400, fish, {
				cardBalanceUsedCents: 80,
				amountDueCents: 320,
				basketDiscountCents: 100,
			}),
		);
		expect(money(onReceipt)).toMatchObject({ total: 320, basket: 180 });
	});

	it("leaves the total alone when the balance is more than it", () => {
		const settled = settleReceipt(receipt(50, fish, balance));
		expect(money(settled)).toMatchObject({ total: 50, basket: undefined });
	});

	it("still says something was charged when a covered receipt has a gap", () => {
		// Read after the balance, with a line missed: a second read can find it.
		const settled = settleReceipt(
			receipt(0, [line("AGUA", 70)], { ...balance, amountDueCents: 0 }),
		);
		expect(money(settled)).toMatchObject({ total: 0, basket: undefined });
		expect(chargedCents(settled)).toBe(80);
	});

	it("needs no printed total when the items show it came off", () => {
		const settled = settleReceipt(
			receipt(420, fish, { cardBalanceUsedCents: 80 }),
		);
		expect(money(settled)).toEqual(spent);
	});
});

describe("settleReceipt: money loaded onto the store's card", () => {
	const fish = [line("PEIXE", 500)];
	const asPaid = {
		total: 500,
		lines: [500],
		discounts: [0],
		basket: undefined,
	};

	it("stays spending when the payment was read as balance", () => {
		// PEIXE 5,00 / TOTAL A PAGAR 5,00 / Cartao Cliente 5,00
		const settled = settleReceipt(
			receipt(500, fish, { cardBalanceUsedCents: 500, amountDueCents: 500 }),
		);
		expect(money(settled)).toEqual(asPaid);
		expect(chargedCents(settled)).toBe(500);
		expect(oracles(settled)).toEqual([]);
	});

	it("stays spending when only part was paid with it", () => {
		// TOTAL A PAGAR 5,00 / Cartao Cliente 3,00 / Multibanco 2,00
		const settled = settleReceipt(
			receipt(500, fish, { cardBalanceUsedCents: 300, amountDueCents: 500 }),
		);
		expect(money(settled)).toEqual(asPaid);
	});

	it("stays spending when the payment was filed as a discount as well", () => {
		const settled = settleReceipt(
			receipt(500, fish, {
				cardBalanceUsedCents: 500,
				basketDiscountCents: 500,
				amountDueCents: 500,
			}),
		);
		expect(money(settled)).toEqual(asPaid);
	});

	it("stays spending when no printed total says which it was", () => {
		const settled = settleReceipt(
			receipt(500, fish, { cardBalanceUsedCents: 500 }),
		);
		expect(money(settled)).toEqual(asPaid);
	});

	it.each([
		["the money given back", 80],
		["the payment", 420],
		["both together", 500],
	])("takes off only what was given back, having read %s", (_, read) => {
		// Desconto Cartao Utilizado 0,80 / TOTAL A PAGAR 4,20 / Cartao Cliente 4,20
		const settled = settleReceipt(
			receipt(500, fish, { cardBalanceUsedCents: read, amountDueCents: 420 }),
		);
		expect(money(settled)).toEqual({ ...asPaid, total: 420, basket: 80 });
		expect(chargedCents(settled)).toBe(500);
	});

	it("leaves the total alone when the two amounts don't fit", () => {
		const settled = settleReceipt(
			receipt(500, fish, { cardBalanceUsedCents: 80, amountDueCents: 410 }),
		);
		expect(money(settled)).toEqual(asPaid);
	});
});

describe("settleReceipt: what adding up can't tell", () => {
	it("leaves money given back as spending when no printed total proves it", () => {
		const settled = settleReceipt(
			receipt(500, [line("PEIXE", 500)], { cardBalanceUsedCents: 80 }),
		);
		expect(money(settled)).toMatchObject({ total: 500, basket: undefined });
	});

	it("leaves card balance that was filed as a discount to begin with", () => {
		const read = receipt(420, [line("PEIXE", 500)], {
			basketDiscountCents: 80,
		});
		expect(settleReceipt(read)).toEqual(read);
	});

	it("drops a real discount when the total was read from before it", () => {
		const settled = settleReceipt(
			receipt(500, [line("QUEIJO", 400, 100), line("PAO", 100)]),
		);
		expect(money(settled)).toMatchObject({ total: 500, lines: [400, 100] });
	});
});

describe("settleReceipt: discounts that really come off", () => {
	it("leaves a receipt with no discount alone", () => {
		const read = receipt(300, [line("PAO", 100), line("LEITE", 200)]);
		expect(settleReceipt(read)).toEqual(read);
	});

	it("leaves line discounts that the total needs, card tier included", () => {
		const read = receipt(
			350,
			[line("SALMAO", 400, 100, { loyaltyDiscountCents: 60 }), line("PAO", 50)],
			{ totalSavingsCents: 100, loyaltySavingsCents: 60 },
		);
		expect(settleReceipt(read)).toEqual(read);
	});

	it("leaves a discount on the whole receipt that the total needs", () => {
		const read = receipt(200, [line("BOLACHAS", 320)], {
			basketDiscountCents: 120,
		});
		expect(settleReceipt(read)).toEqual(read);
	});

	it("keeps the line discounts when their sum was filed as a receipt discount too", () => {
		const settled = settleReceipt(
			receipt(355, [line("CEBOLA", 200, 25), line("COXA", 200, 20)], {
				totalSavingsCents: 45,
				basketDiscountCents: 45,
			}),
		);
		expect(money(settled)).toEqual({
			total: 355,
			lines: [175, 180],
			discounts: [25, 20],
			basket: undefined,
		});
	});

	it("leaves a refunded deposit and its line discounts", () => {
		const read = receipt(290, [line("QUEIJO", 400, 100), deposit(-10)]);
		expect(settleReceipt(read)).toEqual(read);
	});

	it("leaves a gap that no printed amount explains, for review to show", () => {
		const read = receipt(1000, [line("QUEIJO", 400, 100)], {
			basketDiscountCents: 50,
		});
		expect(settleReceipt(read)).toEqual(read);
		// With the balance off both the total and the items, it is as wide.
		const settled = settleReceipt({
			...read,
			cardBalanceUsedCents: 30,
			amountDueCents: 970,
		});
		expect(money(settled)).toMatchObject({ total: 970, basket: 80 });
	});
});
