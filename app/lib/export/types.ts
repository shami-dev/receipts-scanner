import type { Amount } from "~/lib/insights/types";

/** What the browser gets to make the files of (`resources.export.ts`). */
export interface ExportData {
	/** The month it is, "2026-12". */
	thisMonth: string;
	/** Every saved receipt once, oldest first. */
	receipts: ExportReceipt[];
	/** The month of each receipt left out as a copy of another one. */
	copies: string[];
	/** How many are still in To review, which are in no file. */
	waiting: number;
}

export interface ExportReceipt {
	/** "2026-12-28" */
	date: string;
	store: string;
	address: string | null;
	currency: string;
	paidCents: number;
	depositCents: number;
	items: ExportItem[];
}

export interface ExportItem {
	name: string;
	/** As the receipt prints it. */
	printed: string;
	category: string;
	subcategory: string;
	packs: number;
	/** What all its packs hold, or null when no size is known. */
	amount: Amount | null;
	paidCents: number;
	/** What it cost before offers and card discounts. */
	fullCents: number;
}
