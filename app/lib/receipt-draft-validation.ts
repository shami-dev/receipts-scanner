/**
 * What stands between a draft and Save. Apart from `receipt-draft.ts`, as this
 * needs the product list and pages that only show a receipt don't.
 */

import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { isPackSizeReadable } from "~/lib/pack-size";
import { needsProductName } from "~/lib/product-filing";
import {
	type ReceiptDraft,
	type ReceiptItemDraft,
	VALID_DEPOSIT_INPUT,
	VALID_DISCOUNT_INPUT,
} from "~/lib/receipt-draft";
import { isStorableCents, isStorableQuantity } from "~/lib/receipt-limits";
import { canonicalizeSubcategory } from "~/lib/receipt-taxonomy";
import { isMeasuredUnit } from "~/lib/reconciliation";

export type ManualItemField =
	| "name"
	| "quantity"
	| "price"
	| "category"
	| "subcategory"
	| "productType";

/**
 * What an item still needs before it can be saved — empty for a finished one.
 *
 * Every item needs a subcategory from its category's list: the list is
 * closed, and an item Pass 2 could not place arrives with none, so this is
 * where the reviewer is asked to choose. One whose printed name is a product
 * that lives somewhere else needs a product type (`needsProductName`). A
 * hand-added item (`entry.manual`)
 * also needs a name, a positive quantity, a price and a chosen category —
 * without them it would save as a nameless, free "Other". A scanned item's
 * other blanks are the scan's, and are flagged by the row itself instead.
 */
export function missingItemFields(entry: ReceiptItemDraft): ManualItemField[] {
	const missing: ManualItemField[] = [];
	if (entry.manual) {
		if (entry.item.rawName.trim() === "") missing.push("name");
		if (entry.item.quantity === null || entry.item.quantity <= 0)
			missing.push("quantity");
		if (entry.item.totalPriceCents <= 0) missing.push("price");
		if (!entry.manual.categoryChosen) missing.push("category");
	}
	if (
		canonicalizeSubcategory(entry.item.category, entry.item.subcategory) ===
		null
	) {
		missing.push("subcategory");
	}
	if (needsProductName(entry.item)) missing.push("productType");
	return missing;
}

/** Whether a line's numbers are ones `isWritableReceiptEdit` accepts. */
function isStorableLine(item: ExtractedReceiptItem): boolean {
	return (
		(item.quantity === null || isStorableQuantity(item.quantity)) &&
		isStorableCents(item.unitPriceCents ?? 0) &&
		isStorableCents(item.grossPriceCents) &&
		isStorableCents(item.discountCents ?? 0) &&
		isStorableCents(item.totalPriceCents)
	);
}

/** Returns the first problem with the draft, or `null` if it is submittable. */
export function validateDraft(draft: ReceiptDraft): string | null {
	if (!draft.store.name.trim()) return "Enter a store name";
	if (draft.items.length === 0) return "Add at least 1 item";
	const unfinished = draft.items.findIndex(
		(entry) => missingItemFields(entry).length > 0,
	);
	if (unfinished !== -1) {
		return `Finish item ${unfinished + 1} or remove it`;
	}
	const unreadableSize = draft.items.findIndex(
		(entry) => !isPackSizeReadable(entry.item),
	);
	if (unreadableSize !== -1) {
		return `Enter the size of item ${unreadableSize + 1} as a weight, volume or count, like 500 g or 12 pieces`;
	}
	const tooLarge = draft.items.findIndex(({ item }) => !isStorableLine(item));
	if (tooLarge !== -1) {
		// Something sold by weight has its weight in Size.
		const { unit, quantity } = draft.items[tooLarge].item;
		if (isMeasuredUnit(unit) && !isStorableQuantity(quantity ?? 0)) {
			return `Check the size of item ${tooLarge + 1}`;
		}
		return `Check the quantity and price of item ${tooLarge + 1}`;
	}
	if (draft.totalPaidCents < 0) return "Enter a total paid of 0 or more";
	if (!isStorableCents(draft.totalPaidCents)) {
		return "Enter a total paid under 10,000,000";
	}
	if (!VALID_DEPOSIT_INPUT.test(draft.depositInput.trim())) {
		return "Enter deposits as an amount, like 0.30 or -0.10";
	}
	if (!isStorableCents(draft.depositCents)) {
		return "Enter deposits under 10,000,000";
	}
	if (!VALID_DISCOUNT_INPUT.test((draft.basketDiscountInput ?? "").trim())) {
		return "Enter the receipt discount as an amount, like 0.50";
	}
	if (!isStorableCents(draft.basketDiscountCents ?? 0)) {
		return "Enter a receipt discount under 10,000,000";
	}
	// A garbled extracted date (month 26, say) that the date field couldn't
	// render and the user never corrected. An implausible-but-real date still
	// saves — that stays advisory (`review-date-plausibility.ts`) — but one
	// that won't parse can't be stored at all.
	if (Number.isNaN(new Date(draft.transactionDate).getTime())) {
		return "Enter a transaction date";
	}
	return null;
}
