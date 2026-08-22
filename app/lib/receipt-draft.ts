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

const CENTS_FIELD = {
	unit: "unitPriceCents",
	total: "totalPriceCents",
} as const satisfies Record<PriceField, keyof ExtractedReceiptItem>;

const INPUT_FIELD = {
	unit: "unitInput",
	total: "totalInput",
} as const satisfies Record<PriceField, keyof ReceiptItemDraft>;

/** A blank row, built fresh each time so no two rows share an object. */
function createEmptyItem(): ExtractedReceiptItem {
	return {
		rawName: "",
		category: "OTHER",
		subcategory: "Uncategorized",
		productType: "",
		quantity: 1,
		unitPriceCents: 0,
		totalPriceCents: 0,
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
			unitInput: centsToInput(item.unitPriceCents),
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

export function updateItemField<Field extends keyof ExtractedReceiptItem>(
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
		item: { ...entry.item, [CENTS_FIELD[field]]: inputToCents(value) },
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
			item: { ...entry.item, [CENTS_FIELD[field]]: Math.round(amount * 100) },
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
				unitInput: centsToInput(item.unitPriceCents),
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
