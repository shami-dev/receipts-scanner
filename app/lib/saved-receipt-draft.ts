import { formatCurrency, formatReceiptDate } from "~/lib/format";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	asPacksSold,
	linePackSize,
	packSizeInput,
	storedPackSize,
} from "~/lib/pack-size";
import { productTypeToSave } from "~/lib/product-type-match";
import { formatDeposit } from "~/lib/receipt-deposits";
import type { ReceiptDraft, ReceiptItemDraft } from "~/lib/receipt-draft";
import {
	CATEGORY_DISPLAY_NAMES,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";
import type { ReceiptDetail, ReceiptDetailItem } from "~/lib/receipts.server";
import { isMeasuredUnit, reconcileReceipt } from "~/lib/reconciliation";

/**
 * The unit price a saved line's receipt printed, as far as the row can say.
 *
 * A weighed line with no weight printed is saved with its total standing in for
 * the price (`toNetLine`). Read back as it is, that would pass for a price per
 * kg nobody printed.
 */
function savedUnitPriceCents(item: ReceiptDetailItem): number | null {
	const isStandIn =
		item.unit !== null &&
		isMeasuredUnit(item.unit) &&
		item.quantityPrinted === null &&
		item.unitPriceCents === item.totalPriceCents;
	return isStandIn ? null : item.unitPriceCents;
}

/** One saved item in the extraction's shape; see `savedReceiptToExtraction`. */
export function savedItemToExtraction(
	item: ReceiptDetailItem,
): ExtractedReceiptItem {
	return asPacksSold({
		rawName: item.rawName,
		category: isValidCategoryId(item.categoryId) ? item.categoryId : "OTHER",
		subcategory: item.subcategoryName,
		productType: item.productTypeName,
		// `?? item.quantity` (the net, already-defaulted column) would be
		// wrong here: a genuinely unprinted amount on a row that HAS these
		// columns must stay `null`, not silently become the net default —
		// see `savedReceiptToExtraction`. Only a row that predates the columns
		// (`unit === null`) falls back to the net quantity at all.
		quantity: item.unit === null ? item.quantity : item.quantityPrinted,
		unit: item.unit ?? (Number.isInteger(item.quantity) ? "pieces" : "kg"),
		unitPriceCents: savedUnitPriceCents(item),
		grossPriceCents: item.grossPriceCents ?? item.totalPriceCents,
		discountCents: item.discountCents ?? 0,
		totalPriceCents: item.totalPriceCents,
		taxClass: item.taxClass ?? "?",
		taxRatePercent: item.taxRatePercent ?? 0,
		originalUnitPriceCents: item.originalUnitPriceCents ?? undefined,
		loyaltyDiscountCents: item.loyaltyDiscountCents ?? undefined,
		discountPercent: item.discountPercent ?? undefined,
		pantryRelevant: item.pantryRelevant,
		...(item.packSize !== null && {
			knownPackSize: { size: item.packSize },
		}),
	});
}

/**
 * A saved receipt in the extraction's shape, so the edit form can run through
 * `createReceiptDraft` and reuse every review component and cue unchanged.
 *
 * `receipt_items` carries the printed breakdown behind its net total
 * (`grossPriceCents`, `discountCents`, `taxClass`, `taxRatePercent` and the
 * promotion fields), so a normal saved row hands that straight back. Only a
 * row written before those columns existed has none, and what it cannot say
 * is filled in the way a hand-typed line is (`createEmptyItem` in
 * `receipt-draft.ts`):
 *
 * - **No discount.** The stored total is already net, so gross = total and
 *   `toNetLine` hands the same pair straight back on save.
 * - **Tax class `"?"`, rate 0** — nothing printed is known any more.
 * - **Unit and printed quantity** come straight off the row when it has them.
 *   Only a line saved before those columns existed falls back to a guess — a
 *   fractional (net, already-defaulted) quantity was weighed (`kg`), a whole
 *   one was counted — the same guess this function always made, now confined
 *   to the rows that predate the real fact.
 * - **A pack read as a weight** (0.4 kg of a 400 g pack) comes back as the
 *   pack it was, see `asPacksSold`.
 * - **Category** falls back to `OTHER` for an id outside today's vocabulary,
 *   which only a row written under an older taxonomy could hold.
 */
export function savedReceiptToExtraction(
	receipt: ReceiptDetail,
): ExtractedReceipt {
	const items = receipt.items.map(savedItemToExtraction);
	return {
		store: { name: receipt.storeName, address: receipt.storeAddress },
		receipt: {
			transactionDate: receipt.transactionDate.toISOString(),
			totalPaidCents: receipt.totalPaidCents,
			depositCents: receipt.depositCents,
			currency: receipt.currency,
			basketDiscountCents: receiptDiscount(receipt, items),
			items,
		},
	};
}

/**
 * The discount on a whole receipt, which isn't stored: what the items and the
 * deposits come to beyond what was paid. The dashboard calls it that too. The
 * rounding of weighed items is none.
 */
function receiptDiscount(
	{ totalPaidCents, depositCents }: ReceiptDetail,
	items: ExtractedReceipt["receipt"]["items"],
): number | undefined {
	const { ok } = reconcileReceipt({
		totalPaidCents: totalPaidCents - depositCents,
		items: items.map(({ rawName, unit, totalPriceCents }) => ({
			rawName,
			unit,
			grossPriceCents: totalPriceCents,
			discountCents: 0,
			totalPriceCents,
		})),
	});
	const cents =
		items.reduce((sum, { totalPriceCents }) => sum + totalPriceCents, 0) +
		depositCents -
		totalPaidCents;
	return !ok && cents > 0 ? cents : undefined;
}

/** "13/09/2026" — the UTC day the date input shows, whatever the viewer's zone. */
function formatChangeDate(iso: string): string {
	return formatReceiptDate(iso, {
		weekday: undefined,
		day: "2-digit",
		month: "2-digit",
	});
}

function lineLabel(entry: ReceiptItemDraft): string {
	return entry.item.rawName.trim() || "unnamed item";
}

/** "Fresh Poultry (Meat & Fish)", or just the category while none is picked. */
function placeLabel(item: ReceiptItemDraft["item"]): string {
	const category = CATEGORY_DISPLAY_NAMES[item.category];
	const subcategory = item.subcategory.trim();
	return subcategory ? `${subcategory} (${category})` : category;
}

/** How many the Qty field says: one of anything sold by weight. */
const howMany = (item: ReceiptItemDraft["item"]) =>
	isMeasuredUnit(item.unit) ? 1 : (item.quantity ?? 1);

/**
 * "size 300 ml → 500 g", or `null`. Judged on what would be stored, so a size
 * that only follows an edited name isn't a change of its own: the new name
 * already says it.
 */
function describeSizeChange(
	was: ReceiptItemDraft["item"],
	now: ReceiptItemDraft["item"],
): string | null {
	const weighed = isMeasuredUnit(was.unit) || isMeasuredUnit(now.unit);
	if (!weighed && storedPackSize(was) === storedPackSize(now)) return null;
	const label = (item: ReceiptItemDraft["item"]) =>
		(isMeasuredUnit(item.unit)
			? packSizeInput({ ...item, packSize: undefined })
			: linePackSize(item)?.label) || "none";
	if (label(was) !== label(now)) return `size ${label(was)} → ${label(now)}`;
	// The same kilo, weighed out now where it was a pack before.
	if (isMeasuredUnit(was.unit) === isMeasuredUnit(now.unit)) return null;
	return isMeasuredUnit(now.unit) ? "sold by weight" : "sold by the piece";
}

/**
 * Every way one line differs from how it was saved, each as one short phrase.
 * `elsewhere` says what the edit does to the same item on other receipts, and
 * goes with the product, the only thing it is about.
 */
function describeLineChanges(
	before: ReceiptItemDraft,
	after: ReceiptItemDraft,
	currency: string,
	elsewhere: string | undefined,
): string[] {
	const name = lineLabel(after);
	const was = before.item;
	const now = after.item;
	const changes: string[] = [];

	if (was.rawName.trim() !== now.rawName.trim()) {
		changes.push(`${lineLabel(before)} → ${name}`);
	}
	// Where it goes and whether it is food follow from the product, so they are
	// only said when the product itself is the same: one of the account's own,
	// moved. A subcategory name reads better than a category, so it leads. A move
	// to another category names both levels on each side — a subcategory is only
	// meaningful under its own category, and every category has its own list.
	const isOtherProduct = was.productType.trim() !== now.productType.trim();
	const isMoved =
		was.category !== now.category ||
		was.subcategory.trim() !== now.subcategory.trim();
	if (isOtherProduct) {
		changes.push(
			`${name}: ${productTypeToSave(was)} → ${productTypeToSave(now)}`,
		);
	} else if (was.category !== now.category) {
		changes.push(`${name}: ${placeLabel(was)} → ${placeLabel(now)}`);
	} else if (isMoved) {
		changes.push(`${name}: ${was.subcategory} → ${now.subcategory}`);
	}
	if (elsewhere && changes.length > 0) {
		changes.push(`${changes.pop()} (${elsewhere})`);
	}
	if (howMany(was) !== howMany(now)) {
		changes.push(`${name}: quantity ${howMany(was)} → ${howMany(now)}`);
	}
	const sizeChange = describeSizeChange(was, now);
	if (sizeChange) changes.push(`${name}: ${sizeChange}`);
	if (was.totalPriceCents !== now.totalPriceCents) {
		changes.push(
			`${name}: ${formatCurrency(was.totalPriceCents, currency)} → ${formatCurrency(
				now.totalPriceCents,
				currency,
			)}`,
		);
	}
	if (
		!isOtherProduct &&
		!isMoved &&
		(was.pantryRelevant !== false) !== (now.pantryRelevant !== false)
	) {
		changes.push(
			`${name}: marked ${now.pantryRelevant === false ? "non-food" : "food"}`,
		);
	}
	return changes;
}

/**
 * What an edit changes, as the save bar restates it — "Total €31.70 → €34.20",
 * "Frango inteiro kg: Fresh Meat → Fresh Poultry". A diff rather than an "Are you sure?":
 * reading back what is about to be written is the check.
 *
 * Lines are matched by their draft id, which `createReceiptDraft` assigns from
 * the saved order and `addItem` never reuses, so a removal can't make the lines
 * after it read as renamed. The amounts read as the form shows them: how many,
 * and how much in each.
 *
 * `elsewhere` holds a note per item id on what becomes of the same item on the
 * user's other receipts, for the items that have one.
 */
export function describeDraftChanges(
	before: ReceiptDraft,
	after: ReceiptDraft,
	elsewhere?: ReadonlyMap<number, string>,
): string[] {
	const { currency } = after;
	const changes: string[] = [];

	if (before.store.name.trim() !== after.store.name.trim()) {
		changes.push(`Store ${before.store.name} → ${after.store.name}`);
	}
	if (
		(before.store.address ?? "").trim() !== (after.store.address ?? "").trim()
	) {
		changes.push("Address edited");
	}
	if (
		formatChangeDate(before.transactionDate) !==
		formatChangeDate(after.transactionDate)
	) {
		changes.push(
			`Date ${formatChangeDate(before.transactionDate)} → ${formatChangeDate(
				after.transactionDate,
			)}`,
		);
	}
	if (before.totalPaidCents !== after.totalPaidCents) {
		changes.push(
			`Total ${formatCurrency(before.totalPaidCents, currency)} → ${formatCurrency(
				after.totalPaidCents,
				currency,
			)}`,
		);
	}

	if (before.depositCents !== after.depositCents) {
		const deposit = (cents: number) =>
			cents === 0 ? "none" : formatDeposit(cents, currency);
		changes.push(
			`Bottle deposits ${deposit(before.depositCents)} → ${deposit(after.depositCents)}`,
		);
	}

	const afterById = new Map(after.items.map((entry) => [entry.id, entry]));
	const beforeIds = new Set(before.items.map((entry) => entry.id));

	for (const entry of before.items) {
		const now = afterById.get(entry.id);
		if (!now) {
			changes.push(`Removed ${lineLabel(entry)}`);
			continue;
		}
		changes.push(
			...describeLineChanges(entry, now, currency, elsewhere?.get(entry.id)),
		);
	}
	for (const entry of after.items) {
		if (!beforeIds.has(entry.id)) changes.push(`Added ${lineLabel(entry)}`);
	}

	return changes;
}
