/**
 * What stands between a draft and Save. Apart from `receipt-draft.ts`, as this
 * needs the product list and pages that only show a receipt don't.
 */

import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { isPackSizeReadable } from "~/lib/pack-size";
import { productOf } from "~/lib/product-filing";
import {
	type ReceiptDraft,
	type ReceiptItemDraft,
	VALID_DEPOSIT_INPUT,
	VALID_DISCOUNT_INPUT,
} from "~/lib/receipt-draft";
import { isStorableCents, isStorableQuantity } from "~/lib/receipt-limits";
import { canonicalizeSubcategory } from "~/lib/receipt-taxonomy";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { isUnanswered } from "~/lib/scan-pick";

export type MissingItemField = "product" | "category" | "quantity" | "price";

/**
 * What an item still needs before it can be saved — empty for a finished one.
 *
 * Every item needs a product (`productOf`), and that product a place. One on
 * the list has its own; one that isn't may have none yet, and then its category
 * is asked for. A hand-added item (`entry.manual`) also needs a positive
 * quantity and a price — without them it would save as a free one. A scanned
 * item's other blanks are the scan's, and are flagged by the row itself instead.
 */
export function missingItemFields(entry: ReceiptItemDraft): MissingItemField[] {
	const { item } = entry;
	const missing: MissingItemField[] = [];
	if (productOf(item) === null) missing.push("product");
	else if (canonicalizeSubcategory(item.category, item.subcategory) === null) {
		missing.push("category");
	}
	if (entry.manual) {
		if (item.quantity === null || item.quantity <= 0) missing.push("quantity");
		if (item.totalPriceCents <= 0) missing.push("price");
	}
	return missing;
}

/** "a product and a price" */
export function listMissing(missing: MissingItemField[]): string {
	const each = missing.map((field) => `a ${field}`);
	const last = each.pop() ?? "";
	return each.length > 0 ? `${each.join(", ")} and ${last}` : last;
}

/** What unfinished items hold Save back for, or null when none does. */
export function describeUnfinished(draft: ReceiptDraft): string | null {
	const unfinished = draft.items.flatMap((entry, index) => {
		const missing = missingItemFields(entry);
		return missing.length > 0 ? [{ number: index + 1, missing }] : [];
	});
	const [first] = unfinished;
	if (!first) return null;
	return unfinished.length === 1
		? `Item ${first.number} needs ${listMissing(first.missing)}`
		: `${unfinished.length} items need a look before you can save`;
}

/**
 * Whether an item is one to look at before saving: unfinished, or a guess of
 * the scan's that nobody has confirmed. Only the first holds Save back.
 */
export function isToCheck(entry: ReceiptItemDraft): boolean {
	return (
		isUnanswered(entry.item.scanPick) || missingItemFields(entry).length > 0
	);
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
	const unfinished = describeUnfinished(draft);
	if (unfinished) return unfinished;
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
