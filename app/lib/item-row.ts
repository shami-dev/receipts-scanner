/** What a closed row of the open receipt says about its item. */

import { formatAmount } from "~/lib/format";
import { lineDiscountCents } from "~/lib/line-discount";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { productOf } from "~/lib/product-filing";
import type { ReceiptItemDraft } from "~/lib/receipt-draft";
import { listMissing, missingItemFields } from "~/lib/receipt-draft-validation";
import { canonicalizeSubcategory, placePath } from "~/lib/receipt-taxonomy";
import { isMeasuredUnit } from "~/lib/reconciliation";

/**
 * Money and quantity are typed as text, not `type="number"`: a number input
 * shows its value in the browser's own language, `3,00` on a Portuguese phone,
 * and nudges it on a stray scroll. `inputMode="decimal"` still brings up the
 * number keys, and a typed comma is read as the decimal point it was meant as.
 */
export const toDecimalText = (value: string): string => value.replace(",", ".");

export interface ItemRow {
	name: string;
	/**
	 * Empty for one added by hand, which isn't on the paper, and where it is
	 * printed as the product is called: "BANANAS" under "Bananas" says nothing.
	 */
	printedName: string;
	/** Where the product is filed. Empty while there is none, or it is called that too. */
	place: string;
	/** The same with its category: "Dairy & Eggs → Cheese". Empty while there is no product. */
	path: string;
	/** Without the currency, which the total above has. */
	price: string;
	/** What makes the price up: "612 g", "2 × 1.05, 0.40 off". */
	detail: string;
	/** "Needs a product and a price", or null. */
	needs: string | null;
	isFood: boolean;
}

export function itemRow(entry: ReceiptItemDraft): ItemRow {
	const { item, manual } = entry;
	const product = productOf(item);
	const printedName = item.rawName.trim();
	const missing = missingItemFields(entry);
	const discountCents = lineDiscountCents(item);
	const name =
		product ?? (item.scanPick?.suggested?.name || printedName || "New item");
	const place =
		(product !== null &&
			canonicalizeSubcategory(item.category, item.subcategory)) ||
		"";
	return {
		name,
		printedName: manual || isSameWords(printedName, name) ? "" : printedName,
		place: isSameWords(place, name) ? "" : place,
		path: product === null ? "" : placePath(item),
		price: priceText(entry, discountCents),
		detail: [
			amountText(item),
			discountCents > 0 ? `${formatAmount(discountCents)} off` : "",
		]
			.filter(Boolean)
			.join(", "),
		needs: missing.length > 0 ? `Needs ${listMissing(missing)}` : null,
		isFood: item.pantryRelevant !== false,
	};
}

const isSameWords = (one: string, other: string): boolean =>
	one.toLowerCase() === other.toLowerCase();

const PRICE = /^\d+(\.\d{1,2})?$/;

function priceText(
	{ item, totalInput }: ReceiptItemDraft,
	discountCents: number,
): string {
	if (!PRICE.test(totalInput.trim())) return "–";
	return item.totalPriceCents === 0 && discountCents > 0
		? "Free"
		: formatAmount(item.totalPriceCents);
}

/** "612 g", "1.2 kg", "2 × 1.05", or nothing for one of something. */
function amountText({
	unit,
	quantity,
	unitPriceCents,
	grossPriceCents,
}: ExtractedReceiptItem): string {
	if (quantity === null) return "";
	if (isMeasuredUnit(unit)) {
		return quantity < 1
			? `${Math.round(quantity * 1000)} ${unit === "kg" ? "g" : "ml"}`
			: `${Number(quantity.toFixed(3))} ${unit}`;
	}
	if (quantity === 1) return "";
	const isExact =
		unitPriceCents !== null &&
		Math.round(unitPriceCents * quantity) === grossPriceCents;
	return isExact
		? `${quantity} × ${formatAmount(unitPriceCents)}`
		: `${quantity} pieces`;
}
