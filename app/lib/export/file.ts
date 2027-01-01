import { toCsv } from "./csv";
import { isInSpan, monthOfReceipt, type Span } from "./months";
import { centsText, itemsTable, receiptsTable, sizeUnit } from "./table";
import type { ExportReceipt } from "./types";
import { toXlsx } from "./xlsx";

export const FILE_KINDS = ["csv", "xlsx", "json"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

const MAKE: Record<
	FileKind,
	{ type: string; content: (receipts: readonly ExportReceipt[]) => BlobPart }
> = {
	csv: {
		type: "text/csv",
		content: (receipts) => toCsv(itemsTable(receipts)),
	},
	xlsx: {
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		content: (receipts) =>
			toXlsx([itemsTable(receipts), receiptsTable(receipts)]),
	},
	json: { type: "application/json", content: toJson },
};

/** Made on the spot, as a phone shares only what it is given right at the tap. */
export function makeExportFile(
	receipts: readonly ExportReceipt[],
	span: Span,
	kind: FileKind,
): File {
	const { type, content } = MAKE[kind];
	const chosen = receipts.filter((receipt) =>
		isInSpan(monthOfReceipt(receipt), span),
	);
	return new File([content(chosen)], fileName(span, kind), { type });
}

/** "receipts-2025-11-to-2026-12.csv" */
export const fileName = ({ from, to }: Span, kind: FileKind): string =>
	`receipts-${from === to ? from : `${from}-to-${to}`}.${kind}`;

/**
 * One entry per receipt. A price is 12.34 and not 1234 cents here, as whoever
 * reads it, person or AI, would take that for a lot of money.
 */
function toJson(receipts: readonly ExportReceipt[]): string {
	const money = (cents: number) => Number(centsText(cents));
	return JSON.stringify(
		receipts.map((receipt) => ({
			date: receipt.date,
			store: receipt.store,
			address: receipt.address,
			currency: receipt.currency,
			totalPaid: money(receipt.paidCents),
			bottleDeposits: money(receipt.depositCents),
			items: receipt.items.map((item) => ({
				name: item.name,
				printedAs: item.printed,
				category: item.category,
				subcategory: item.subcategory,
				packs: item.packs,
				totalSize: item.amount && {
					value: item.amount.value,
					unit: sizeUnit(item.amount.unit),
				},
				priceBeforeDiscount: money(item.fullCents),
				pricePaid: money(item.paidCents),
			})),
		})),
		null,
		"\t",
	);
}
