import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import {
	isPackSizeReadable,
	readWeighedAmount,
	tidyPackSize,
} from "~/lib/pack-size";
import { readTypedPackSize } from "~/lib/product-name";
import { productTypeToSave } from "~/lib/product-type-match";
import { splitDepositLines } from "~/lib/receipt-deposits";
import {
	isStorableCents,
	readQuantity,
	TOO_MUCH_CENTS,
} from "~/lib/receipt-limits";
import { printedUnitPriceCents } from "~/lib/receipt-net-price";
import {
	type CategoryId,
	isNotFood,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { reconcileDraft } from "~/lib/review-reconciliation";
import { chainKeyOf } from "~/lib/store-chain";
import { canonicalStoreName } from "~/lib/store-name";

/**
 * The review form's model, kept deliberately separate from `ExtractedReceipt`.
 *
 * Two things the extraction shape cannot carry:
 *
 * - **Stable row identities.** Items are removable, so a React key derived
 *   from the array index would follow the position rather than the row, and
 *   the wrong row's inputs would jump to a new position after a removal.
 * - **Raw input text.** Prices are integer cents and quantity is a nullable
 *   number in the model, but a user halfway through typing `1.` or `0.685`
 *   has entered something that is not yet a number. Round-tripping through
 *   the parsed value on every keystroke would erase the trailing dot, so the
 *   raw string is kept next to each of them.
 */
export type ReceiptItemDraft = {
	/** Unique for the lifetime of the draft; used only as a React key. */
	id: number;
	item: ExtractedReceiptItem;
	quantityInput: string;
	unitInput: string;
	totalInput: string;
	/**
	 * Set only on a row the user added by hand ("Add item"), never on one the
	 * scan produced. Such a row is typed from the paper rather than checked
	 * against a reading, so it gets a shorter form, starts blank, must be
	 * finished before Save (`missingItemFields`), and leaves the totals
	 * alone when removed (`removeItem`).
	 */
	manual?: true;
	/**
	 * The editor of a saved receipt only: the user asked for this item's
	 * product on their other receipts with the same item too. Kept while there
	 * is nothing to change (`same-item.ts`), so that trying another product and
	 * coming back doesn't untick it.
	 */
	changeElsewhere?: boolean;
	/**
	 * How the line was sold before Qty or Size turned it from counted into
	 * weighed, or the other way round (`soldAs`). Set only while it differs, so
	 * that putting the fields back puts the line back, printed price included.
	 */
	soldBefore?: Pick<
		ExtractedReceiptItem,
		"unit" | "unitPriceCents" | "grossPriceCents"
	>;
};

export type ReceiptDraft = {
	store: ExtractedReceipt["store"];
	transactionDate: string;
	currency: ExtractedReceipt["receipt"]["currency"];
	totalPaidCents: number;
	totalPaidInput: string;
	/**
	 * A basket-level discount with no line to attribute it to, netted out of
	 * the lines-versus-total comparison by the live reconciliation check the
	 * same way the `total` oracle does. Usually absent. Editable only through
	 * `basketDiscountInput`, so a misread one (money loaded onto a store card,
	 * read as a discount) can be corrected or cleared.
	 */
	basketDiscountCents?: number;
	/**
	 * Raw text of the Receipt discount field. Set only when the scan read a
	 * basket discount, or a saved receipt's items come to more than was paid, and kept once set, so the field shows on those receipts
	 * alone and doesn't vanish while being cleared. It isn't offered anywhere
	 * else because nothing stores it: Save keeps the total paid, not the
	 * discount.
	 */
	basketDiscountInput?: string;
	/**
	 * The receipt's deposits, net and signed (`receipt-deposits.ts`) — one
	 * amount, not lines. Counted towards the total paid by the live
	 * reconciliation check, never towards the items.
	 */
	depositCents: number;
	/** Raw text of the Bottle deposits field; blank for no deposit. */
	depositInput: string;
	items: ReceiptItemDraft[];
	/** Next id to hand out. Never reused, so keys stay unique after removals. */
	nextItemId: number;
	/**
	 * Sum of `totalPriceCents` for every *non*-non-food line removed this
	 * session (see `removeItem`) — a non-food-flagged removal instead
	 * subtracts straight from `totalPaidCents`. Lets the live reconciliation
	 * check (`review-reconciliation.ts`) tell a gap the user caused on
	 * purpose apart from one the extraction caused by mistake, without
	 * asserting the printed total itself changed. Reset to zero by
	 * `commitTotalPaid` — a hand-edited total is the user reconciling it
	 * their own way, and stacking this on top would double-count.
	 */
	excludedCents: number;
};

/** Which of an item's two money fields an edit refers to. */
export type PriceField = "unit" | "total";

const INPUT_FIELD = {
	unit: "unitInput",
	total: "totalInput",
} as const satisfies Record<PriceField, keyof ReceiptItemDraft>;

/** The other of the two money fields — what an edit to one has to keep in step. */
const OTHER_PRICE_FIELD = {
	unit: "total",
	total: "unit",
} as const satisfies Record<PriceField, PriceField>;

/**
 * Writes one of the two money fields, deriving the other through `quantity` so
 * a line can never persist a unit price, quantity and total that disagree.
 *
 * - **Unit price edited:** `totalPriceCents` becomes `round(quantity × unit)`.
 *   A typed unit price is a correction with no discount information behind
 *   it, so the discount decomposition is dropped with it — `discountCents`
 *   and `loyaltyDiscountCents` both go to zero and `grossPriceCents` matches
 *   the new total. Both, not just the first: a line left with a stale
 *   loyalty discount but no general discount reads as "discounted below the
 *   printed price by more than the printed price", which both looks wrong
 *   and, downstream, inflates price history's plotted price (which adds the
 *   loyalty discount back in) by exactly that stale amount. On an
 *   undiscounted line this changes nothing about the discount fields.
 * - **Total edited:** `unitPriceCents` becomes `round(total ÷ quantity)`
 *   (or the total itself, if quantity is zero or negative — there is nothing
 *   sensible to divide by). The printed discount is assumed still accurate
 *   and is kept, with `grossPriceCents` moving to keep
 *   `gross - discount === total`, same as before this derivation existed.
 *
 *   On a discounted line this repaints the Unit field with a *derived* net
 *   price rather than the printed pre-discount one — e.g. correcting a
 *   receipt-printed total on a line discounted from €9.00 to €7.52 shows
 *   €7.52 in the unit field too, a number that appears nowhere on the paper.
 *   That is the point of making the two fields agree rather than a side
 *   effect to work around: it is exactly what `toNetLine`
 *   (`receipt-net-price.ts`) already derives at the persistence boundary for
 *   any discounted line, now surfaced on screen instead of computed silently
 *   after the user has stopped looking.
 *
 * `quantity` is treated as `1` when the receipt printed none, matching
 * `toNetLine`'s reading of the same field at the persistence boundary. Dividing
 * a total by a `quantity` it does not evenly divide rounds to the nearest cent,
 * same as everywhere else in this file — round-tripping the result back through
 * the other branch can land a cent off the original total, which is rounding,
 * not a bug.
 */
function setPriceCents(
	item: ExtractedReceiptItem,
	field: PriceField,
	cents: number,
): ExtractedReceiptItem {
	const quantity = item.quantity ?? 1;

	if (isWeightUnknown(item)) {
		// A price per kg and a total with no weight between them: neither says
		// anything about the other.
		if (field === "unit" && item.unitPriceCents !== null) {
			return { ...item, unitPriceCents: cents };
		}
		const discountCents = field === "unit" ? 0 : item.discountCents;
		return {
			...item,
			totalPriceCents: cents,
			discountCents,
			...(field === "unit" && { loyaltyDiscountCents: 0 }),
			grossPriceCents: cents + (discountCents ?? 0),
		};
	}

	if (field === "unit") {
		const totalPriceCents = Math.round(quantity * cents);
		return {
			...item,
			unitPriceCents: cents,
			totalPriceCents,
			discountCents: 0,
			loyaltyDiscountCents: 0,
			grossPriceCents: totalPriceCents,
		};
	}

	const unitPriceCents = quantity > 0 ? Math.round(cents / quantity) : cents;
	return {
		...item,
		totalPriceCents: cents,
		unitPriceCents,
		grossPriceCents: cents + (item.discountCents ?? 0),
	};
}

/**
 * Something sold by weight or volume whose receipt didn't print how much. Its
 * Size is blank, and there is no price per kg to work out.
 */
function isWeightUnknown(
	item: Pick<ExtractedReceiptItem, "unit" | "quantity">,
): boolean {
	return isMeasuredUnit(item.unit) && item.quantity === null;
}

/**
 * With no weight printed, only a unit price tells whether the price field holds
 * a price per kg (`isPricedPerMeasure`), so a scan's `0` for "none" can't stay.
 */
function withKnownPriceKind(item: ExtractedReceiptItem): ExtractedReceiptItem {
	return isWeightUnknown(item)
		? { ...item, unitPriceCents: printedUnitPriceCents(item) }
		: item;
}

/**
 * Whether the line's unit price is a price per kg or l. Not so for a weight
 * nobody knows, unless the receipt printed the price: the field then shows the
 * price of the one thing bought.
 */
export function isPricedPerMeasure(
	item: Pick<ExtractedReceiptItem, "unit" | "quantity" | "unitPriceCents">,
): boolean {
	return (
		isMeasuredUnit(item.unit) &&
		(item.quantity !== null || item.unitPriceCents !== null)
	);
}

/** The input string for a price field, formatted from the item's current cents. */
function priceInputFor(field: PriceField, item: ExtractedReceiptItem): string {
	return field === "unit"
		? unitPriceToInput(item)
		: centsToInput(item.totalPriceCents);
}

/**
 * What the Qty field starts out as: how many were bought. That is one for
 * something sold by weight, whose weight is its Size. A receipt that printed no
 * quantity is read as one too — the same reading `setPriceCents` gives the
 * field and `toNetLine` gives it again at persistence.
 */
function quantityInputFor(
	item: Pick<ExtractedReceiptItem, "unit" | "quantity">,
): string {
	return isMeasuredUnit(item.unit) ? "1" : String(item.quantity ?? 1);
}

/**
 * A blank row, built fresh each time so no two rows share an object. A row a
 * user typed has no printed tax class to report, and `"?"` says so — an empty
 * string would claim the receipt showed one. Subcategory starts empty: it
 * comes with the product, which has to be picked before Save
 * (`missingItemFields`). "OTHER" is only there because a category can't be
 * blank, so nothing is shown for it until then.
 */
function createEmptyItem(): ExtractedReceiptItem {
	return {
		rawName: "",
		category: "OTHER",
		subcategory: "",
		productType: "",
		// Prefilled with a real 1 rather than left null — a hand-added row is
		// required to have a positive quantity (`missingItemFields`), so
		// starting it already valid means the row doesn't open red on a field
		// the vast majority of lines never need to touch.
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 0,
		grossPriceCents: 0,
		discountCents: 0,
		totalPriceCents: 0,
		taxClass: "?",
		taxRatePercent: 0,
		// A row a user typed is a row a user meant to count.
		pantryRelevant: true,
	};
}

/* ---------- Value conversion ---------- */

function centsToInput(cents: number): string {
	return (cents / 100).toFixed(2);
}

/**
 * Parses an input's raw text, treating anything unparseable as zero. A larger
 * number than a receipt can hold (a barcode pasted into a price, `1e400`) stops
 * at the first amount that is too much, which `validateDraft` refuses.
 *
 * An amount pasted from elsewhere can have a euro sign, spaces, or a mark
 * between the thousands. Commas are points by now (`toDecimalText`), so of
 * several points only the last is the decimal one.
 */
function parseAmount(value: string): number {
	const parsed = Number.parseFloat(
		value.replace(/[€\s]/g, "").replace(/[.,](?=.*[.,]\d)/g, ""),
	);
	const tooMuch = TOO_MUCH_CENTS / 100;
	return Number.isNaN(parsed)
		? 0
		: Math.min(Math.max(parsed, -tooMuch), tooMuch);
}

export function inputToCents(value: string): number {
	return Math.round(parseAmount(value) * 100);
}

/** What the Bottle deposits field accepts: blank, or a signed amount with at most two decimals. */
export const VALID_DEPOSIT_INPUT = /^(-?\d+(\.\d{1,2})?)?$/;

/** What the Receipt discount field accepts: blank, or an amount with at most two decimals. */
export const VALID_DISCOUNT_INPUT = /^(\d+(\.\d{1,2})?)?$/;

/** The Bottle deposits field stays blank, rather than `0.00`, on a receipt with none. */
function depositToInput(cents: number): string {
	return cents === 0 ? "" : centsToInput(cents);
}

/**
 * What the unit-price field shows. A receipt often prints none — one pack at
 * €2.40 has only the €2.40 — and the field then shows what the line works out
 * to per unit, before any discount, like a printed one. Only the text: the
 * model keeps its `null` until the user types, so nothing claims the receipt
 * printed it.
 */
export function unitPriceToInput(
	item: Pick<
		ExtractedReceiptItem,
		"unitPriceCents" | "totalPriceCents" | "discountCents" | "quantity" | "unit"
	>,
): string {
	const printed = printedUnitPriceCents(item);
	if (printed !== null) return centsToInput(printed);
	const quantity = item.quantity ?? 1;
	const beforeDiscountCents = item.totalPriceCents + (item.discountCents ?? 0);
	return centsToInput(
		quantity > 0
			? Math.round(beforeDiscountCents / quantity)
			: beforeDiscountCents,
	);
}

/**
 * Brings a worked-out unit price (`unitPriceToInput`) back in step after a
 * change to the quantity it was worked out from. One the receipt
 * printed or the user typed stands as it is.
 */
function withWorkedOutUnitPrice(entry: ReceiptItemDraft): ReceiptItemDraft {
	return entry.manual || printedUnitPriceCents(entry.item) !== null
		? entry
		: { ...entry, unitInput: unitPriceToInput(entry.item) };
}

/** `<input type="date">` wants `YYYY-MM-DD`; the model holds an ISO string. */
export function toDateInputValue(iso: string): string {
	return iso.slice(0, 10);
}

/** Noon UTC keeps the date from sliding a day in either direction's timezone. */
export function fromDateInputValue(value: string): string {
	return value ? `${value}T12:00:00.000Z` : "";
}

/* ---------- Construction ---------- */

/**
 * The form has no field for these two, so a number no receipt has (a barcode
 * read as a price) would stop Save with nothing on screen to correct.
 */
function withoutMisreadPromotions(
	item: ExtractedReceiptItem,
): Partial<ExtractedReceiptItem> {
	return {
		...(!isStorableCents(item.originalUnitPriceCents) && {
			originalUnitPriceCents: undefined,
		}),
		...(!isStorableCents(item.loyaltyDiscountCents) && {
			loyaltyDiscountCents: undefined,
		}),
	};
}

/**
 * Builds the review form's state from an extraction.
 *
 * Deposit lines are split off the items here as well as at ingest: a pending
 * row extracted before ingest did it still has them among its items, and
 * would otherwise be reviewed as a negative-priced item.
 *
 * The per-line `pantryRelevant` flag is read defensively even though the type
 * says it is always there: a draft is stored as JSON in `pending_receipts` and
 * replayed days later, so a review opened after this shipped may be reading a
 * row written before it. Missing means "nobody judged", which is `true` — the
 * line is assumed to be food — rather than a non-food flag the user never
 * asked for.
 */
export function createReceiptDraft(extracted: ExtractedReceipt): ReceiptDraft {
	const { items, depositCents: lineDepositCents } = splitDepositLines(
		extracted.receipt.items,
	);
	const depositCents = (extracted.receipt.depositCents ?? 0) + lineDepositCents;
	const basketDiscountCents = extracted.receipt.basketDiscountCents ?? 0;
	return {
		store: {
			...extracted.store,
			name: canonicalStoreName(extracted.store.name),
		},
		transactionDate: extracted.receipt.transactionDate,
		currency: extracted.receipt.currency,
		totalPaidCents: extracted.receipt.totalPaidCents,
		totalPaidInput: centsToInput(extracted.receipt.totalPaidCents),
		basketDiscountCents: extracted.receipt.basketDiscountCents,
		...(basketDiscountCents > 0 && {
			basketDiscountInput: centsToInput(basketDiscountCents),
		}),
		depositCents,
		depositInput: depositToInput(depositCents),
		items: items.map((item, index) => ({
			id: index,
			item: {
				...withKnownPriceKind(item),
				pantryRelevant: item.pantryRelevant !== false,
				...withoutMisreadPromotions(item),
			},
			quantityInput: quantityInputFor(item),
			unitInput: unitPriceToInput(item),
			totalInput: centsToInput(item.totalPriceCents),
		})),
		nextItemId: items.length,
		excludedCents: 0,
	};
}

/**
 * A draft parked with "Review later", ready to edit again. One parked before
 * unprinted unit prices were worked out still holds "0.00" as their text, and
 * one parked before weights moved to Size holds them in Qty. A hand-added item
 * parked with a product but no name takes the product's, as one does now, and
 * one parked blank is left out.
 */
export function resumeReceiptDraft(draft: ReceiptDraft): ReceiptDraft {
	return {
		...draft,
		items: withoutBlankItems(draft)
			.items.map(withHandAddedName)
			.map((entry) =>
				withWorkedOutUnitPrice(
					isMeasuredUnit(entry.item.unit)
						? {
								...entry,
								item: withKnownPriceKind(entry.item),
								quantityInput: "1",
							}
						: entry,
				),
			),
	};
}

function withHandAddedName(entry: ReceiptItemDraft): ReceiptItemDraft {
	const { rawName, productType } = entry.item;
	return entry.manual && rawName.trim() === ""
		? { ...entry, item: { ...entry.item, rawName: productType } }
		: entry;
}

export function toExtractedReceipt(draft: ReceiptDraft): ExtractedReceipt {
	return {
		store: draft.store,
		receipt: {
			transactionDate: draft.transactionDate,
			totalPaidCents: draft.totalPaidCents,
			currency: draft.currency,
			basketDiscountCents: draft.basketDiscountCents,
			// Left out at 0, like on the extraction: absent means none.
			...(draft.depositCents !== 0 && { depositCents: draft.depositCents }),
			items: draft.items.map((entry) => entry.item),
		},
	};
}

/**
 * Whether the draft still matches the extraction it was built from, judged only
 * on what the review form can change (store, date, currency, total, relevance,
 * items).
 *
 * Both sides are put through `toExtractedReceipt(createReceiptDraft(...))` first
 * so the comparison sees the same projection: `toExtractedReceipt` never emits
 * the extraction-time-only fields (`reconciliation`, `isPurchase`), and
 * `createReceiptDraft` applies the same per-line `pantryRelevant` default to
 * each side. Comparing a raw loader extraction against `toExtractedReceipt(draft)`
 * would always differ — the extraction carries `reconciliation`, the projection
 * drops it — and report every untouched review as edited.
 *
 * Intentionally conservative: it errs towards reporting an edit. Interacting
 * with a field without semantically changing it can still trip it — blurring an
 * unprinted quantity writes `1`, re-picking the same day rewrites the time to
 * noon UTC — which only ever means an extra confirmation, never a lost edit.
 */
export function draftMatchesExtraction(
	draft: ReceiptDraft,
	extracted: ExtractedReceipt,
): boolean {
	return draftsMatch(draft, createReceiptDraft(extracted));
}

/**
 * Whether two drafts hold the same receipt — the same projection
 * `draftMatchesExtraction` compares, for a review reopened from a parked
 * draft rather than from the extraction.
 */
export function draftsMatch(a: ReceiptDraft, b: ReceiptDraft): boolean {
	return (
		JSON.stringify(toExtractedReceipt(withoutBlankItems(a))) ===
		JSON.stringify(toExtractedReceipt(withoutBlankItems(b)))
	);
}

/* ---------- Transitions (each returns a new draft) ---------- */

/**
 * A size from last time is one chain's, so naming another puts it aside —
 * marked rather than removed, as the name is still being typed.
 */
function withSizesOfStore(
	entry: ReceiptItemDraft,
	chainKey: string,
): ReceiptItemDraft {
	const known = entry.item.knownPackSize;
	if (!known?.lastTime) return entry;
	const { otherStore: _, ...lastTime } = known.lastTime;
	return {
		...entry,
		item: {
			...entry.item,
			knownPackSize: {
				...known,
				lastTime:
					lastTime.chainKey === chainKey
						? lastTime
						: { ...lastTime, otherStore: true },
			},
		},
	};
}

export function updateStore(
	draft: ReceiptDraft,
	field: "name" | "address",
	value: string,
): ReceiptDraft {
	const store = {
		...draft.store,
		[field]: field === "address" ? value || null : value,
	};
	const chainKey = chainKeyOf(store.name, store.address);
	return {
		...draft,
		store,
		items: draft.items.map((entry) => withSizesOfStore(entry, chainKey)),
	};
}

export function updateTransactionDate(
	draft: ReceiptDraft,
	isoDate: string,
): ReceiptDraft {
	return { ...draft, transactionDate: isoDate };
}

/** Keystroke on the total field: keep the raw text, track the parsed cents. */
export function updateTotalPaidInput(
	draft: ReceiptDraft,
	value: string,
): ReceiptDraft {
	return {
		...draft,
		totalPaidInput: value,
		totalPaidCents: inputToCents(value),
	};
}

/**
 * Blur on the total field: normalise the raw text to two decimals. Also
 * clears `excludedCents` — a hand-typed total is the user's own reconciled
 * number, so any deletions tracked before this edit no longer need to be
 * netted against it (see `ReceiptDraft.excludedCents`).
 */
export function commitTotalPaid(draft: ReceiptDraft): ReceiptDraft {
	const amount = parseAmount(draft.totalPaidInput);
	return {
		...draft,
		totalPaidInput: amount.toFixed(2),
		totalPaidCents: Math.round(amount * 100),
		excludedCents: 0,
	};
}

/**
 * Keystroke on the Bottle deposits field: keep the raw text, track the parsed cents.
 * Unlike the total it may go negative — a refund voucher larger than the
 * charges — and blank means none.
 */
export function updateDepositInput(
	draft: ReceiptDraft,
	value: string,
): ReceiptDraft {
	return { ...draft, depositInput: value, depositCents: inputToCents(value) };
}

/** Blur on the Bottle deposits field: two decimals, or blank for none. */
export function commitDeposit(draft: ReceiptDraft): ReceiptDraft {
	const depositCents = inputToCents(draft.depositInput);
	return { ...draft, depositCents, depositInput: depositToInput(depositCents) };
}

/**
 * Keystroke on the Receipt discount field: keep the raw text, track the parsed
 * cents. Blank means none — `undefined`, as on an extraction that read none,
 * so `draftMatchesExtraction` sees a cleared discount as absent.
 */
export function updateBasketDiscountInput(
	draft: ReceiptDraft,
	value: string,
): ReceiptDraft {
	return {
		...draft,
		basketDiscountInput: value,
		basketDiscountCents: basketDiscountFromInput(value),
	};
}

/** Blur on the Receipt discount field: two decimals, or blank for none. */
export function commitBasketDiscount(draft: ReceiptDraft): ReceiptDraft {
	const basketDiscountCents = basketDiscountFromInput(
		draft.basketDiscountInput ?? "",
	);
	return {
		...draft,
		basketDiscountCents,
		basketDiscountInput:
			basketDiscountCents === undefined
				? ""
				: centsToInput(basketDiscountCents),
	};
}

/** Blank, unreadable or negative is no discount; `validateDraft` flags the
 * last two, so a typed minus never reaches the footer's sums. */
function basketDiscountFromInput(value: string): number | undefined {
	const cents = inputToCents(value);
	return cents > 0 ? cents : undefined;
}

function mapItem(
	draft: ReceiptDraft,
	id: number,
	change: (entry: ReceiptItemDraft) => ReceiptItemDraft,
): ReceiptDraft {
	return {
		...draft,
		items: draft.items.map((entry) =>
			entry.id === id ? change(entry) : entry,
		),
	};
}

/**
 * The four money fields and the amount bought are excluded on purpose. The
 * money fields are bound to each other by `gross - discount === total`, and a
 * straight write here would break that silently — `updateItemPriceInput` /
 * `commitItemPrice` are the way in. `quantity`, `unit` and `packSize` are what
 * the Qty and Size fields say between them, so they only change together —
 * `updateItemQuantityInput` / `commitItemQuantity` and `updateItemPackSizeInput`
 * / `commitItemPackSize` are the way in. What the item is and where it is filed
 * change together too, with `setItemProduct` and `setItemPlace`.
 */
export type EditableItemField = Exclude<
	keyof ExtractedReceiptItem,
	| "unitPriceCents"
	| "grossPriceCents"
	| "discountCents"
	| "totalPriceCents"
	| "quantity"
	| "unit"
	| "packSize"
	| "category"
	| "subcategory"
	| "productType"
>;

export function updateItemField<Field extends EditableItemField>(
	draft: ReceiptDraft,
	id: number,
	field: Field,
	value: ExtractedReceiptItem[Field],
): ReceiptDraft {
	return mapItem(draft, id, (entry) => ({
		...entry,
		item: { ...entry.item, [field]: value },
	}));
}

/** Where a product lives, which is where its items are filed. */
export interface ItemPlace {
	category: CategoryId;
	/** Blank for a new product nobody has found a place for yet. */
	subcategory: string;
}

/**
 * Someone picked a product for the item. Its place comes with it, and so does
 * whether it is food, so the four can't disagree. Picking the one that was
 * there already is an answer too (`ScanPick.answered`).
 *
 * A hand-added item has no field for the name on the receipt, so it goes by its
 * product's, unless it was given one before.
 */
export function setItemProduct(
	draft: ReceiptDraft,
	id: number,
	product: ItemPlace & { name: string },
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const { rawName, productType, scanPick } = entry.item;
		const { name, category, subcategory } = product;
		const followsProduct =
			entry.manual && (rawName.trim() === "" || rawName === productType);
		return {
			...entry,
			item: {
				...entry.item,
				rawName: followsProduct ? name : rawName,
				productType: name,
				category,
				subcategory,
				pantryRelevant: !isNotFood(product),
				...(scanPick && { scanPick: { ...scanPick, answered: true } }),
			},
		};
	});
}

/**
 * Moves the product of an item, one that isn't on the list, somewhere else. It
 * has one home, so every item of it on the receipt goes along.
 */
export function setItemPlace(
	draft: ReceiptDraft,
	id: number,
	{ category, subcategory }: ItemPlace,
): ReceiptDraft {
	const moved = draft.items.find((entry) => entry.id === id)?.item;
	if (!moved) return draft;
	const nameKey = subcategoryKey(productTypeToSave(moved));
	const isMoved = ({ item }: ReceiptItemDraft) =>
		subcategoryKey(productTypeToSave(item)) === nameKey &&
		item.category === moved.category &&
		item.subcategory === moved.subcategory;
	return {
		...draft,
		items: draft.items.map((entry) =>
			entry.id === id || isMoved(entry)
				? {
						...entry,
						item: {
							...entry.item,
							category,
							subcategory,
							pantryRelevant: !isNotFood({ category, subcategory }),
						},
					}
				: entry,
		),
	};
}

export function setChangeElsewhere(
	draft: ReceiptDraft,
	id: number,
	changeElsewhere: boolean,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => ({ ...entry, changeElsewhere }));
}

type AmountSold = Pick<ExtractedReceiptItem, "unit" | "quantity">;

/**
 * What the Qty and Size fields say between them. One thing weighed out is its
 * weight (1 × 0.514 kg is 0.514 kg); anything else is that many packs. `null`
 * while the size doesn't read.
 *
 * Blank says nothing, so the line is then sold the way it came: by a weight
 * nobody knows, or as one piece. A weight typed over a weight stays one.
 */
function amountOnScreen(
	entry: ReceiptItemDraft,
	count: number,
	size: string,
): AmountSold | null {
	if (count !== 1) return { unit: "pieces", quantity: count };
	const { unit: cameAs } = entry.soldBefore ?? entry.item;
	if (size.trim() === "") {
		return { unit: cameAs, quantity: isMeasuredUnit(cameAs) ? null : 1 };
	}
	const soldBy = isMeasuredUnit(entry.item.unit) ? entry.item.unit : cameAs;
	return (
		readWeighedAmount(size, soldBy) ??
		(readTypedPackSize(size) ? { unit: "pieces", quantity: 1 } : null)
	);
}

/**
 * The line sold as `amount`. Going from counted to weighed, or back, its unit
 * price priced the other thing, so it is dropped and worked out afresh — unless
 * it fits the new amount too, as when a scan read bananas at 2.99/kg as one
 * piece, or the line is only going back to what it was.
 */
function soldAs(entry: ReceiptItemDraft, amount: AmountSold): ReceiptItemDraft {
	const { soldBefore, ...rest } = entry;
	const { unit, unitPriceCents, grossPriceCents } = entry.item;
	const item = { ...entry.item, ...amount };
	if (amount.unit === unit) return { ...entry, item };

	const goingBack = amount.unit === soldBefore?.unit;
	const fits =
		unitPriceCents !== null &&
		amount.quantity !== null &&
		Math.abs(Math.round(amount.quantity * unitPriceCents) - grossPriceCents) <=
			1;
	const priced = {
		...item,
		unitPriceCents:
			goingBack && grossPriceCents === soldBefore.grossPriceCents
				? soldBefore.unitPriceCents
				: fits
					? unitPriceCents
					: null,
	};
	return {
		...rest,
		...(!goingBack && {
			soldBefore: soldBefore ?? { unit, unitPriceCents, grossPriceCents },
		}),
		item: priced,
		unitInput: unitPriceToInput(priced),
	};
}

/**
 * Keystroke on the Size field: keep the raw text, and sell the line as what the
 * two fields now say (`amountOnScreen`). Text that doesn't read yet moves
 * nothing but itself.
 */
export function updateItemPackSizeInput(
	draft: ReceiptDraft,
	id: number,
	value: string,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const { unit, quantity } = entry.item;
		const typed = { ...entry, item: { ...entry.item, packSize: value } };
		const count = isMeasuredUnit(unit) ? 1 : (quantity ?? 1);
		const amount = amountOnScreen(entry, count, value);
		// Still so many packs: only what each holds has changed.
		if (!amount || (amount.unit === "pieces" && unit === "pieces")) {
			return typed;
		}
		return withDerivedUnitPrice({
			...soldAs(typed, amount),
			quantityInput: "1",
		});
	});
}

/**
 * Blur on the Size field: write the size the one way sizes are written, and
 * let go of it again if it says what the name does (`tidyPackSize`), or if it
 * is a weight, which the line's quantity and unit now hold.
 */
export function commitItemPackSize(
	draft: ReceiptDraft,
	id: number,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => ({
		...entry,
		item: {
			...entry.item,
			packSize:
				isMeasuredUnit(entry.item.unit) && isPackSizeReadable(entry.item)
					? undefined
					: tidyPackSize(entry.item),
		},
	}));
}

/**
 * A quantity change re-derives a unit price that came from the total rather
 * than leaving the first one standing: always on a hand-added row, which has
 * no unit-price field — its line total is what the user copies off the paper —
 * and on a scanned one whose receipt printed none.
 */
function withDerivedUnitPrice(entry: ReceiptItemDraft): ReceiptItemDraft {
	if (!entry.manual) return withWorkedOutUnitPrice(entry);
	const item = setPriceCents(entry.item, "total", entry.item.totalPriceCents);
	return {
		...entry,
		item,
		unitInput:
			entry.totalInput.trim() === "" ? "" : priceInputFor("unit", item),
	};
}

/**
 * Keystroke on the quantity field: keep the raw text so a `0.` or a trailing
 * `.` typed while entering `0.685` survives instead of collapsing to `0` on
 * every render. Only writes `item.quantity` when the text already parses to a
 * non-negative number — mid-typing text that doesn't yet parse (an empty
 * field, a lone `.`) or a transient negative (a `-` typed while entering
 * `-3`, which a bare `type="number"` input does accept as a keystroke) leaves
 * the last good quantity in place rather than adopting either. That "last
 * good quantity" is exactly what `commitItemQuantity` falls back to on blur,
 * so the two only agree if this never writes a value blur would reject.
 *
 * Something sold by weight is one of it, whatever it weighs. Any other number
 * makes it that many packs of that weight; back at one, it is weighed again.
 */
export function updateItemQuantityInput(
	draft: ReceiptDraft,
	id: number,
	value: string,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const { item } = entry;
		const typed = { ...entry, quantityInput: value };
		const quantity = readQuantity(value);
		const weighed = isMeasuredUnit(item.unit);
		if (quantity === null) {
			return withDerivedUnitPrice(typed);
		}
		if (weighed && quantity === 0) return typed;
		// The number already there, typed again.
		if (quantity === (weighed ? 1 : item.quantity)) {
			return withDerivedUnitPrice(typed);
		}

		// A weight becomes the size of the packs. It is written the way scales
		// print it, so that at one it reads as a weight again.
		const weight =
			weighed && item.quantity
				? `${item.quantity.toFixed(3)} ${item.unit}`
				: "";
		const size = item.packSize ?? weight;
		const sold = soldAs(
			typed,
			amountOnScreen(entry, quantity, size) ?? { unit: "pieces", quantity },
		);
		const packSize = isMeasuredUnit(sold.item.unit)
			? undefined
			: size || item.packSize;
		return withDerivedUnitPrice({
			...sold,
			item: { ...sold.item, packSize },
		});
	});
}

/** Blur on the quantity field: normalise the raw text, falling back to the
 * last valid quantity (or 1) if what's left doesn't parse or is negative. A
 * hand-added row left blank stays blank — `null`, read as one — rather than
 * having a `1` written into a field the user chose not to fill. */
export function commitItemQuantity(
	draft: ReceiptDraft,
	id: number,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		// Its weight is in Size, and a weight nobody printed must not turn into
		// 1 kg because someone passed through this field.
		if (isMeasuredUnit(entry.item.unit)) {
			return { ...entry, quantityInput: "1" };
		}
		if (entry.manual && entry.quantityInput.trim() === "") {
			return withDerivedUnitPrice({
				...entry,
				quantityInput: "",
				item: { ...entry.item, quantity: null },
			});
		}
		const quantity =
			readQuantity(entry.quantityInput) ?? entry.item.quantity ?? 1;
		return withDerivedUnitPrice({
			...entry,
			quantityInput: String(quantity),
			item: { ...entry.item, quantity },
		});
	});
}

export function updateItemPriceInput(
	draft: ReceiptDraft,
	id: number,
	field: PriceField,
	value: string,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const item = setPriceCents(entry.item, field, inputToCents(value));
		const other = OTHER_PRICE_FIELD[field];
		return {
			...entry,
			[INPUT_FIELD[field]]: value,
			// The field being typed into keeps the user's raw text; the other one
			// just moved and shows its new value immediately, the same way it
			// would in a spreadsheet.
			[INPUT_FIELD[other]]: priceInputFor(other, item),
			item,
		};
	});
}

/**
 * Blur on a price field: tidy its text to two decimals. The amount itself was
 * written on each keystroke (`updateItemPriceInput`), so this must not write it
 * again — passing through a field untouched would then edit the line: a
 * worked-out unit price would replace the printed total, a discounted line
 * would lose its discount, and a weighed one its printed price per kg.
 */
export function commitItemPrice(
	draft: ReceiptDraft,
	id: number,
	field: PriceField,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		// A hand-added row's price left blank stays blank rather than turning
		// into a typed-looking `0.00` — it is still unfinished, not free.
		if (entry.manual && entry[INPUT_FIELD[field]].trim() === "") {
			return {
				...entry,
				unitInput: "",
				totalInput: "",
				item: setPriceCents(entry.item, field, 0),
			};
		}
		// A price per kg cleared off a line of unknown weight is gone.
		const cleared =
			field === "unit" &&
			isWeightUnknown(entry.item) &&
			entry.item.unitPriceCents === 0;
		const item = cleared ? { ...entry.item, unitPriceCents: null } : entry.item;
		return {
			...entry,
			item,
			[INPUT_FIELD[field]]: priceInputFor(field, item),
		};
	});
}

/**
 * "Remove discount" on a line: the line's price goes back to its gross,
 * undiscounted amount. For a saving the scan read as taken off at the till
 * when the receipt only reported it (Continente's POUPANCA, under a line
 * already at its shelf-tag price). Goes through `setPriceCents` on the unit
 * field, which zeroes both discounts and keeps `gross - discount === total`.
 */
export function removeItemDiscount(
	draft: ReceiptDraft,
	id: number,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const { quantity, grossPriceCents, unitPriceCents } = entry.item;
		const units = quantity ?? 1;
		// A unit price that already prices the gross (the printed 12.99/kg on
		// 0.5 kg = 6.50) stays as printed; re-deriving it would read 13.00.
		// Otherwise — none printed, or a net one an Item total edit derived —
		// it is worked out from the gross.
		const keepsUnit =
			unitPriceCents !== null &&
			Math.round(units * unitPriceCents) === grossPriceCents;
		const unitCents = keepsUnit
			? unitPriceCents
			: units > 0
				? Math.round(grossPriceCents / units)
				: grossPriceCents;
		const item = {
			...setPriceCents(entry.item, "unit", unitCents),
			// With no weight to divide by, a printed price per kg stands.
			...(isWeightUnknown(entry.item) && {
				unitPriceCents,
				discountCents: 0,
				loyaltyDiscountCents: 0,
			}),
			// Rounding the unit price can land the total a cent off the gross;
			// the gross is what the line cost before the discount, so it wins.
			grossPriceCents,
			totalPriceCents: grossPriceCents,
		};
		return {
			...entry,
			unitInput: priceInputFor("unit", item),
			totalInput: priceInputFor("total", item),
			item,
		};
	});
}

/** Every field starts empty except quantity, which starts at a real 1. */
export function addItem(draft: ReceiptDraft): ReceiptDraft {
	return {
		...draft,
		items: [
			...draft.items,
			{
				id: draft.nextItemId,
				item: createEmptyItem(),
				quantityInput: "1",
				unitInput: "",
				totalInput: "",
				manual: true,
			},
		],
		nextItemId: draft.nextItemId + 1,
	};
}

/** Added by hand with nothing typed in it yet, so there is nothing to keep. */
export function isBlankItem({
	manual,
	item,
	quantityInput,
	totalInput,
}: ReceiptItemDraft): boolean {
	return (
		manual === true &&
		// A weight typed as its size is in the unit and quantity.
		item.unit === "pieces" &&
		[item.rawName, item.productType, item.packSize ?? "", totalInput].every(
			(text) => text.trim() === "",
		) &&
		["", "1"].includes(quantityInput.trim())
	);
}

/**
 * The draft as it counts: a new item is part of the receipt from the first
 * thing typed in it. Before that it is no change to ask about, save or keep.
 */
export function withoutBlankItems(draft: ReceiptDraft): ReceiptDraft {
	return draft.items.some(isBlankItem)
		? { ...draft, items: draft.items.filter((entry) => !isBlankItem(entry)) }
		: draft;
}

/** Whether the items cost exactly this much more than was paid. */
function isTooMuchBy(draft: ReceiptDraft, cents: number): boolean {
	const { matches, gapCents } = reconcileDraft(draft);
	return cents > 0 && !matches && gapCents === -cents;
}

/**
 * Removing a scanned line always drops the total out of step with the items,
 * but not always for the same reason, so the fix differs:
 *
 * - **A line the model flagged `pantryRelevant: false`** was, as far as the
 *   model could tell, still a real, paid-for part of the purchase — the
 *   non-food cue's own copy already promises removing it takes its price out
 *   of the receipt total too, not just the item list. So this subtracts it
 *   from `totalPaidCents` (and reformats `totalPaidInput` to match) rather
 *   than leaving the total to visibly disagree with a "Matches" verdict.
 * - **Any other line** (food-flagged, or one the model never judged) has no
 *   such promise attached, and removing it is more often a correction — a
 *   duplicate or hallucinated row the printed total may never have counted
 *   in the first place. Shrinking `totalPaidCents` there could push it
 *   *below* the real number and manufacture a fresh mismatch, so its price
 *   goes to `excludedCents` instead: the live reconciliation check nets it
 *   out of the gap without asserting the total itself changed.
 *
 * A **hand-added line** is neither: the printed total never counted it and
 * the scan never read it, so removing it just undoes adding it. The same goes
 * for a line that costs exactly what the items were too much.
 */
export function removeItem(draft: ReceiptDraft, id: number): ReceiptDraft {
	const removed = draft.items.find((entry) => entry.id === id);
	const removedCents = removed?.item.totalPriceCents ?? 0;
	const items = draft.items.filter((entry) => entry.id !== id);

	if (removed?.manual || isTooMuchBy(draft, removedCents)) {
		return { ...draft, items };
	}

	if (removed?.item.pantryRelevant === false) {
		const restCents = draft.totalPaidCents - removedCents;
		const totalPaidCents = Math.max(0, restCents);
		const rest = {
			...draft,
			items,
			totalPaidCents,
			totalPaidInput: centsToInput(totalPaidCents),
		};
		if (restCents >= 0 || !draft.basketDiscountCents) return rest;
		// A discount on the whole receipt had paid for part of it, so the rest of
		// the items don't need as much.
		const discount = Math.max(0, draft.basketDiscountCents + restCents);
		return {
			...rest,
			basketDiscountCents: discount,
			basketDiscountInput: centsToInput(discount),
		};
	}

	return {
		...draft,
		items,
		excludedCents: draft.excludedCents + removedCents,
	};
}
