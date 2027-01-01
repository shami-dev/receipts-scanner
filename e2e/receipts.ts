import type { MadeUpItem, MadeUpReceipt } from "./receipt-file";

export const MILK: MadeUpItem = {
	name: "LEITE MEIO GORDO 1L",
	product: "Milk",
	cents: 95,
};
const BANANAS: MadeUpItem = {
	name: "BANANA",
	product: "Bananas",
	cents: 187,
	quantity: 1.245,
	unit: "kg",
};
const EGGS: MadeUpItem = {
	name: "OVOS L 12UN",
	product: "Eggs",
	cents: 299,
	discountCents: 50,
};

/** A day of last month: the dashboard opens on the latest month with receipts. */
function lastMonth(day: number): string {
	const now = new Date();
	const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, day));
	return date.toISOString().slice(0, 10);
}

/** Milk, bananas and eggs for €5.31. */
export const receiptFrom = (
	store: string,
	day: number,
	rest: Partial<MadeUpReceipt> = {},
): MadeUpReceipt => ({
	store,
	date: lastMonth(day),
	items: [MILK, BANANAS, EGGS],
	...rest,
});
