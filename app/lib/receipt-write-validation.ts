import type { ExtractedReceipt } from "~/lib/openai.server";
import { isPackSizeReadable } from "~/lib/pack-size";
import {
	canonicalizeSubcategory,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";

/**
 * Whether an edited receipt is structurally something the persistence layer
 * can write. Both `/to-review/receipt` and `/receipts/:id`'s edit action run this
 * on a client-supplied payload before trusting none of it further.
 *
 * Money must arrive as integer cents and quantities as finite numbers — both
 * feed `toNetLine`'s arithmetic. Deposits arrive as the receipt's one signed
 * amount, never as a line (`receipt-deposits.ts`). Each line's category and
 * subcategory must be a pair from the fixed taxonomy: the list is closed, and
 * `lineTaxonomy` (`receipts.server.ts`) refuses anything else.
 */
export function isWritableReceiptEdit(edited: ExtractedReceipt): boolean {
	return (
		typeof edited?.store?.name === "string" &&
		edited.store.name.trim() !== "" &&
		(edited.store.address === null ||
			typeof edited.store.address === "string") &&
		Number.isInteger(edited.receipt?.totalPaidCents) &&
		edited.receipt.totalPaidCents >= 0 &&
		(edited.receipt.depositCents === undefined ||
			Number.isInteger(edited.receipt.depositCents)) &&
		Array.isArray(edited.receipt.items) &&
		edited.receipt.items.length > 0 &&
		!Number.isNaN(new Date(edited.receipt.transactionDate).getTime()) &&
		edited.receipt.items.every(
			(item) =>
				typeof item?.rawName === "string" &&
				item.isDeposit !== true &&
				typeof item.subcategory === "string" &&
				typeof item.productType === "string" &&
				isValidCategoryId(item.category) &&
				canonicalizeSubcategory(item.category, item.subcategory) !== null &&
				(item.packSize === undefined ||
					(typeof item.packSize === "string" && isPackSizeReadable(item))) &&
				(item.knownPackSize === undefined ||
					(typeof item.knownPackSize?.size === "string" &&
						(item.knownPackSize.lastTime === undefined ||
							typeof item.knownPackSize.lastTime?.productKey === "string") &&
						isPackSizeReadable({
							...item,
							packSize: item.knownPackSize.size,
						}))) &&
				(item.quantity === null ||
					(Number.isFinite(item.quantity) && item.quantity >= 0)) &&
				(item.unitPriceCents === null ||
					Number.isInteger(item.unitPriceCents)) &&
				Number.isInteger(item.grossPriceCents) &&
				Number.isInteger(item.discountCents) &&
				Number.isInteger(item.totalPriceCents),
		)
	);
}
