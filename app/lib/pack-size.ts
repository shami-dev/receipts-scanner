/**
 * The size of the pack a line bought: the 300 ml of `CLARA LÍQUIDA 300 ML`.
 *
 * It sits beside the quantity and never replaces it. Two of those are still
 * 2 pieces at the price printed for one; the size only says what each holds,
 * which is what a price per kg, per litre or per piece needs. A size can be a
 * count too, the 12 of `12 OVOS CLASSE L`. `amountBought` puts the two together.
 *
 * The size comes from one of two places, and `packSize` on a line (and
 * `receipt_items.pack_size`) says which:
 *
 * - **Absent** (`null` in the database): read off the printed name, afresh each
 *   time. That is the usual case, so it follows a corrected name, and every
 *   receipt saved before the column existed has its sizes too.
 * - **Text**: what a person typed, as `PackSize.label` writes it. Blank text
 *   means they cleared a size the name does give, and it stays cleared.
 */

import { formatCurrency } from "~/lib/format";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import {
	BASE_UNITS_PER,
	type PackSize,
	pricePerMeasureCents,
	readPackSize,
	readTypedPackSize,
} from "~/lib/product-name";
import { isNotFood } from "~/lib/receipt-taxonomy";

type PackedLine = Pick<
	ExtractedReceiptItem,
	"rawName" | "unit" | "category" | "subcategory" | "packSize"
>;

/** Everything a line bought, in one measure — see `amountBought`. */
export type AmountBought = Pick<
	PackSize,
	"per" | "totalInBaseUnit" | "drained"
>;

/**
 * Whether a line has a pack size at all. One sold by weight or volume already
 * says how much it was, and off the food list a size can be what the thing
 * holds rather than what is in it: `SACOS LIXO 30L`.
 */
export function takesPackSize(
	item: Pick<PackedLine, "unit" | "category" | "subcategory">,
): boolean {
	return item.unit === "pieces" && !isNotFood(item);
}

/** A person's own size where there is one, blank included; otherwise the name's. */
export function packSizeFrom(
	rawName: string,
	typed: string | null | undefined,
): PackSize | null {
	return typed == null ? readPackSize(rawName) : readTypedPackSize(typed);
}

/** The line's size, or `null` when it takes none or none is known. */
export function linePackSize(item: PackedLine): PackSize | null {
	return takesPackSize(item) ? packSizeFrom(item.rawName, item.packSize) : null;
}

/** What the Size field shows: the text being typed, or the size in the name. */
export function packSizeInput(item: PackedLine): string {
	return item.packSize ?? readPackSize(item.rawName)?.label ?? "";
}

/**
 * Whether the line's size can be saved: blank, or a size that reads. Always
 * true where the line takes none, since whatever it holds is then not saved.
 */
export function isPackSizeReadable(item: PackedLine): boolean {
	return (
		item.packSize === undefined ||
		!takesPackSize(item) ||
		item.packSize.trim() === "" ||
		readTypedPackSize(item.packSize) !== null
	);
}

/**
 * A typed size as it is kept: written the one way every size is, and absent
 * again when it says no more than the name does, so that it goes on following
 * the name. Text that doesn't read stays as typed, for the field to point at.
 */
export function tidyPackSize(
	item: Pick<PackedLine, "rawName" | "packSize">,
): string | undefined {
	if (item.packSize === undefined) return undefined;
	const nameLabel = readPackSize(item.rawName)?.label ?? "";
	const label =
		item.packSize.trim() === ""
			? ""
			: (readTypedPackSize(item.packSize)?.label ?? item.packSize);
	return label === nameLabel ? undefined : label;
}

/** The line's `receipt_items.pack_size`: only what the name doesn't say itself. */
export function storedPackSize(item: PackedLine): string | null {
	return takesPackSize(item) && isPackSizeReadable(item)
		? (tidyPackSize(item) ?? null)
		: null;
}

/**
 * Whether a multipack's quantity may be counting its single bottles: a receipt
 * that says six of a `6X1.5L` could be charging for six bottles or six packs,
 * and nothing on it says which.
 */
export function mayCountSingles(size: PackSize, quantity: number): boolean {
	return size.count > 1 && quantity % size.count === 0;
}

/**
 * How much a line bought in all: its quantity times its size, or just its
 * quantity where it was sold by kg or l. In whole base units
 * (`BASE_UNITS_PER`), so two lines of one measure compare exactly.
 *
 * `null` where that isn't known. A piece with no size is one of those, and not
 * "1 piece": a box of eggs whose name gives no count would pass for one egg.
 */
export function amountBought(
	item: PackedLine & Pick<ExtractedReceiptItem, "quantity">,
): AmountBought | null {
	if (item.unit !== "pieces") {
		const amount = Math.round((item.quantity ?? 0) * BASE_UNITS_PER[item.unit]);
		return amount > 0
			? { per: item.unit, totalInBaseUnit: amount, drained: false }
			: null;
	}
	const size = linePackSize(item);
	const quantity = item.quantity ?? 1;
	if (size === null || quantity <= 0 || mayCountSingles(size, quantity)) {
		return null;
	}
	return {
		per: size.per,
		totalInBaseUnit: Math.round(size.totalInBaseUnit * quantity),
		drained: size.drained,
	};
}

/** "per l", "per kg drained", "per piece". */
export function measureLabel(size: Pick<PackSize, "per" | "drained">): string {
	return `per ${size.per}${size.drained ? " drained" : ""}`;
}

/**
 * "€8.00 per l" — what was paid for the line, over everything its packs hold.
 * Absent when there is no size, or nothing it could honestly be worked out
 * from, and on a line sold by kg or l, whose unit price already says it.
 */
export function pricePerMeasureText(
	item: PackedLine & Pick<ExtractedReceiptItem, "quantity" | "totalPriceCents">,
	currency: string,
): string | undefined {
	if (item.unit !== "pieces" || item.totalPriceCents <= 0) return undefined;
	const bought = amountBought(item);
	if (bought === null) return undefined;
	const cents = pricePerMeasureCents(item.totalPriceCents, bought);
	return `${formatCurrency(cents, currency)} ${measureLabel(bought)}`;
}
