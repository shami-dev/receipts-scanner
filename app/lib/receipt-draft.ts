import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";

/**
 * The review form's model, kept deliberately separate from `ExtractedReceipt`.
 *
 * Two things the extraction shape cannot carry:
 *
 * - **Stable row identities.** Items are reorderable and removable, so a React
 *   key derived from the array index would follow the position rather than the
 *   row, and inputs would swap their contents on a drag.
 * - **Raw input text.** Prices are integer cents in the model, but a user
 *   halfway through typing `1.` has entered something that is not yet a number.
 *   Round-tripping through cents on every keystroke would erase the trailing
 *   dot, so the raw string is kept next to the parsed value.
 */
export type ReceiptItemDraft = {
	/** Unique for the lifetime of the draft; used only as a React key. */
	id: number;
	item: ExtractedReceiptItem;
	unitInput: string;
	totalInput: string;
};

export type ReceiptDraft = {
	store: ExtractedReceipt["store"];
	transactionDate: string;
	currency: ExtractedReceipt["receipt"]["currency"];
	totalPaidCents: number;
	totalPaidInput: string;
	items: ReceiptItemDraft[];
	/** Next id to hand out. Never reused, so keys stay unique after removals. */
	nextItemId: number;
};

/** Which of an item's two money fields an edit refers to. */
export type PriceField = "unit" | "total";

const INPUT_FIELD = {
	unit: "unitInput",
	total: "totalInput",
} as const satisfies Record<PriceField, keyof ReceiptItemDraft>;

/**
 * Writes one of the two money fields, keeping the line's own arithmetic true.
 *
 * `totalPriceCents` is the net figure, with the receipt's gross price and
 * discount sitting behind it under `gross - discount === total`. Editing the
 * total therefore moves the gross with it and leaves the printed discount
 * alone, so the line still reconciles when it reaches
 * `persistExtractedReceipts`.
 *
 * The unit price displays what the receipt *printed*, which on a discounted
 * line is the pre-discount price — so `toNetLine` normally ignores it and
 * derives the net one from the total. A price a user types is different: it is
 * a correction, and it has to survive to the database. Taking it as the net
 * unit price is what makes it survive, and dropping the discount decomposition
 * with it is the honest consequence — once a human overrides the price, the
 * model's reading of how that line broke down no longer describes it. On an
 * undiscounted line this is a no-op.
 */
function setPriceCents(
	item: ExtractedReceiptItem,
	field: PriceField,
	cents: number,
): ExtractedReceiptItem {
	if (field === "unit") {
		return {
			...item,
			unitPriceCents: cents,
			discountCents: 0,
			grossPriceCents: item.totalPriceCents,
		};
	}
	return {
		...item,
		totalPriceCents: cents,
		grossPriceCents: cents + (item.discountCents ?? 0),
	};
}

/**
 * A blank row, built fresh each time so no two rows share an object. A row a
 * user typed has no printed tax class to report, and `"?"` says so — an empty
 * string would claim the receipt showed one.
 */
function createEmptyItem(): ExtractedReceiptItem {
	return {
		rawName: "",
		category: "OTHER",
		subcategory: "Uncategorized",
		productType: "",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 0,
		grossPriceCents: 0,
		discountCents: 0,
		totalPriceCents: 0,
		taxClass: "?",
		taxRatePercent: 0,
	};
}

/* ---------- Value conversion ---------- */

export function centsToInput(cents: number): string {
	return (cents / 100).toFixed(2);
}

/** Parses an input's raw text, treating anything unparseable as zero. */
export function parseAmount(value: string): number {
	const parsed = Number.parseFloat(value);
	return Number.isNaN(parsed) ? 0 : parsed;
}

export function inputToCents(value: string): number {
	return Math.round(parseAmount(value) * 100);
}

/**
 * The unit-price input needs a number, but the receipt may not have printed a
 * unit price at all. An unprinted one shows as `0.00` and only becomes a real
 * `0` if the user actually types in the field.
 */
export function unitPriceToInput(cents: number | null): string {
	return centsToInput(cents ?? 0);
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

export function createReceiptDraft(extracted: ExtractedReceipt): ReceiptDraft {
	return {
		store: extracted.store,
		transactionDate: extracted.receipt.transactionDate,
		currency: extracted.receipt.currency,
		totalPaidCents: extracted.receipt.totalPaidCents,
		totalPaidInput: centsToInput(extracted.receipt.totalPaidCents),
		items: extracted.receipt.items.map((item, index) => ({
			id: index,
			item,
			unitInput: unitPriceToInput(item.unitPriceCents),
			totalInput: centsToInput(item.totalPriceCents),
		})),
		nextItemId: extracted.receipt.items.length,
	};
}

export function toExtractedReceipt(draft: ReceiptDraft): ExtractedReceipt {
	return {
		store: draft.store,
		receipt: {
			transactionDate: draft.transactionDate,
			totalPaidCents: draft.totalPaidCents,
			currency: draft.currency,
			items: draft.items.map((entry) => entry.item),
		},
	};
}

/* ---------- Transitions (each returns a new draft) ---------- */

export function updateStore(
	draft: ReceiptDraft,
	field: "name" | "address",
	value: string,
): ReceiptDraft {
	return {
		...draft,
		store: {
			...draft.store,
			[field]: field === "address" ? value || null : value,
		},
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

/** Blur on the total field: normalise the raw text to two decimals. */
export function commitTotalPaid(draft: ReceiptDraft): ReceiptDraft {
	const amount = parseAmount(draft.totalPaidInput);
	return {
		...draft,
		totalPaidInput: amount.toFixed(2),
		totalPaidCents: Math.round(amount * 100),
	};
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
 * The four money fields are excluded on purpose: they are bound to each other
 * by `gross - discount === total`, and a straight write here would break that
 * silently. `updateItemPriceInput` / `commitItemPrice` are the way in.
 */
export type EditableItemField = Exclude<
	keyof ExtractedReceiptItem,
	"unitPriceCents" | "grossPriceCents" | "discountCents" | "totalPriceCents"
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

export function updateItemPriceInput(
	draft: ReceiptDraft,
	id: number,
	field: PriceField,
	value: string,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => ({
		...entry,
		[INPUT_FIELD[field]]: value,
		item: setPriceCents(entry.item, field, inputToCents(value)),
	}));
}

export function commitItemPrice(
	draft: ReceiptDraft,
	id: number,
	field: PriceField,
): ReceiptDraft {
	return mapItem(draft, id, (entry) => {
		const amount = parseAmount(entry[INPUT_FIELD[field]]);
		return {
			...entry,
			[INPUT_FIELD[field]]: amount.toFixed(2),
			item: setPriceCents(entry.item, field, Math.round(amount * 100)),
		};
	});
}

export function addItem(draft: ReceiptDraft): ReceiptDraft {
	const item = createEmptyItem();
	return {
		...draft,
		items: [
			...draft.items,
			{
				id: draft.nextItemId,
				item,
				unitInput: unitPriceToInput(item.unitPriceCents),
				totalInput: centsToInput(item.totalPriceCents),
			},
		],
		nextItemId: draft.nextItemId + 1,
	};
}

export function removeItem(draft: ReceiptDraft, id: number): ReceiptDraft {
	return { ...draft, items: draft.items.filter((entry) => entry.id !== id) };
}

export function moveItem(
	draft: ReceiptDraft,
	fromIndex: number,
	toIndex: number,
): ReceiptDraft {
	if (fromIndex === toIndex) return draft;
	const items = [...draft.items];
	const [moved] = items.splice(fromIndex, 1);
	if (!moved) return draft;
	items.splice(toIndex, 0, moved);
	return { ...draft, items };
}

/* ---------- Validation ---------- */

/** Returns the first problem with the draft, or `null` if it is submittable. */
export function validateDraft(draft: ReceiptDraft): string | null {
	if (!draft.store.name.trim()) return "Store name is required.";
	if (draft.items.length === 0) return "At least one item is required.";
	if (draft.totalPaidCents < 0) return "Total paid must be non-negative.";
	return null;
}
