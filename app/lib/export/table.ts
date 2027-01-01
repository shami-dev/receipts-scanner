import type { ExportItem, ExportReceipt } from "./types";

/**
 * The export as tables, for CSV and Excel alike. Amounts of money stay in whole
 * cents until they are written down.
 */

export type Cell =
	| string
	| null
	| { number: number }
	| { cents: number }
	/** "2026-12-28" */
	| { date: string };

export interface Column {
	name: string;
	/** In characters, for Excel. */
	width: number;
}

export interface Table {
	name: string;
	columns: readonly Column[];
	rows: Cell[][];
}

const number = (value: number): Cell => ({ number: value });
const money = (cents: number): Cell => ({ cents });

const ITEM_COLUMNS = [
	{ name: "Receipt", width: 9 },
	{ name: "Date", width: 12 },
	{ name: "Store", width: 20 },
	{ name: "Item", width: 26 },
	{ name: "Printed as", width: 30 },
	{ name: "Category", width: 20 },
	{ name: "Subcategory", width: 22 },
	{ name: "Packs", width: 8 },
	{ name: "Total size", width: 11 },
	{ name: "Size unit", width: 10 },
	{ name: "Price before discount", width: 21 },
	{ name: "Price paid", width: 12 },
	{ name: "Currency", width: 10 },
] as const satisfies readonly Column[];

/**
 * One row per item, and one for what was paid beside them, so that "Price paid"
 * adds up to what the receipts do. The names are the dashboard's own.
 */
export function itemsTable(receipts: readonly ExportReceipt[]): Table {
	return {
		name: "Items",
		columns: ITEM_COLUMNS,
		rows: receipts.flatMap((receipt, index) => {
			const row = (cells: Cell[]): Cell[] => [
				number(index + 1),
				{ date: receipt.date },
				receipt.store,
				...cells,
				receipt.currency,
			];
			return [
				...receipt.items.map((item) => row(itemCells(item))),
				...besideItems(receipt).map(({ name, paidCents, fullCents }) =>
					row([
						name,
						"",
						name,
						"",
						null,
						null,
						"",
						money(fullCents),
						money(paidCents),
					]),
				),
			];
		}),
	};
}

const itemCells = (item: ExportItem): Cell[] => [
	item.name,
	item.printed,
	item.category,
	item.subcategory,
	number(item.packs),
	item.amount && number(item.amount.value),
	item.amount ? sizeUnit(item.amount.unit) : "",
	money(item.fullCents),
	money(item.paidCents),
];

export const sizeUnit = (unit: "g" | "ml" | "piece"): string =>
	unit === "piece" ? "pieces" : unit;

/** What a receipt came to beyond its items. */
function besideItems({
	paidCents,
	depositCents,
	items,
}: ExportReceipt): { name: string; paidCents: number; fullCents: number }[] {
	const itemsCents = items.reduce((total, item) => total + item.paidCents, 0);
	const rest = paidCents - itemsCents - depositCents;
	return [
		{
			name: "Bottle deposits",
			paidCents: depositCents,
			fullCents: depositCents,
		},
		rest < 0
			? { name: "Discounts", paidCents: rest, fullCents: 0 }
			: { name: "Not itemised", paidCents: rest, fullCents: rest },
	].filter((extra) => extra.paidCents !== 0);
}

const RECEIPT_COLUMNS = [
	{ name: "Receipt", width: 9 },
	{ name: "Date", width: 12 },
	{ name: "Store", width: 20 },
	{ name: "Address", width: 40 },
	{ name: "Items", width: 8 },
	{ name: "Bottle deposits", width: 15 },
	{ name: "Total paid", width: 12 },
	{ name: "Currency", width: 10 },
] as const satisfies readonly Column[];

/** One row per receipt, under the number its items have in the other table. */
export function receiptsTable(receipts: readonly ExportReceipt[]): Table {
	return {
		name: "Receipts",
		columns: RECEIPT_COLUMNS,
		rows: receipts.map((receipt, index) => [
			number(index + 1),
			{ date: receipt.date },
			receipt.store,
			receipt.address,
			number(receipt.items.length),
			money(receipt.depositCents),
			money(receipt.paidCents),
			receipt.currency,
		]),
	};
}

/** "-12.05", from whole cents and without a float in between. */
export function centsText(cents: number): string {
	const digits = String(Math.abs(cents)).padStart(3, "0");
	return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
