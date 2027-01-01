import type { ExportItem, ExportReceipt } from "./types";

/** Made-up receipts for the tests of this folder. */

export const item = (
	name: string,
	paidCents: number,
	more: Partial<ExportItem> = {},
): ExportItem => ({
	name,
	printed: name.toUpperCase(),
	category: "Pantry",
	subcategory: "Spices",
	packs: 1,
	amount: null,
	paidCents,
	fullCents: paidCents,
	...more,
});

export const receipt = (
	date: string,
	items: ExportItem[],
	more: Partial<ExportReceipt> = {},
): ExportReceipt => ({
	date,
	store: "Pennywren",
	address: null,
	currency: "EUR",
	paidCents: items.reduce((total, { paidCents }) => total + paidCents, 0),
	depositCents: 0,
	items,
	...more,
});
