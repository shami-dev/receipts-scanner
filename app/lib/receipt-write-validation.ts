import type { ExtractedReceipt } from "~/lib/openai.server";
import { isPackSizeReadable } from "~/lib/pack-size";
import {
	CURRENCY_CODE,
	isStorableCents,
	isStorableQuantity,
} from "~/lib/receipt-limits";
import {
	canonicalizeSubcategory,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";
import { UNITS } from "~/lib/reconciliation";

/**
 * Whether an edited receipt is structurally something the persistence layer
 * can write. Both `/to-review/receipt` and `/receipts/:id`'s edit action run this
 * on a client-supplied payload before trusting none of it further.
 *
 * Money must arrive as integer cents and quantities as numbers, both of a size
 * that can be stored and read back (`receipt-limits.ts`) — they feed
 * `toNetLine`'s arithmetic. Deposits arrive as the receipt's one signed
 * amount, never as a line (`receipt-deposits.ts`). Each line's category and
 * subcategory must be a pair from the fixed taxonomy: the list is closed, and
 * `fileItem` (`product-rows.server.ts`) refuses anything else.
 */
export function isWritableReceiptEdit(edited: ExtractedReceipt): boolean {
	return (
		typeof edited?.store?.name === "string" &&
		edited.store.name.trim() !== "" &&
		(edited.store.address === null ||
			typeof edited.store.address === "string") &&
		isStorableCents(edited.receipt?.totalPaidCents) &&
		edited.receipt.totalPaidCents >= 0 &&
		(edited.receipt.depositCents === undefined ||
			isStorableCents(edited.receipt.depositCents)) &&
		typeof edited.receipt.currency === "string" &&
		CURRENCY_CODE.test(edited.receipt.currency) &&
		Array.isArray(edited.receipt.items) &&
		edited.receipt.items.length > 0 &&
		typeof edited.receipt.transactionDate === "string" &&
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
				(item.scanPick === undefined ||
					((item.scanPick?.productId === null ||
						typeof item.scanPick?.productId === "string") &&
						(item.scanPick.answered === undefined ||
							item.scanPick.answered === true))) &&
				UNITS.includes(item.unit) &&
				(item.quantity === null || isStorableQuantity(item.quantity)) &&
				(item.unitPriceCents === null ||
					isStorableCents(item.unitPriceCents)) &&
				isStorableCents(item.grossPriceCents) &&
				isStorableCents(item.discountCents) &&
				isStorableCents(item.totalPriceCents) &&
				(item.originalUnitPriceCents === undefined ||
					isStorableCents(item.originalUnitPriceCents)) &&
				(item.loyaltyDiscountCents === undefined ||
					isStorableCents(item.loyaltyDiscountCents)) &&
				typeof item.taxClass === "string" &&
				Number.isFinite(item.taxRatePercent) &&
				(item.discountPercent === undefined ||
					Number.isFinite(item.discountPercent)),
		)
	);
}
