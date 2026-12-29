/**
 * The same item on a user's other receipts: what the receipt editor offers to
 * change along when an item's category, subcategory or product type is fixed.
 *
 * "The same" is `normalizeProductName`'s answer, the one a scan is matched by:
 * capitals, accents, spacing and how a size is written don't count, another
 * size does. Nothing here guesses that two similar names are one item.
 */

import { describeCount } from "~/lib/format";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { type AddedNames, productKeyOf } from "~/lib/product-filing";
import { normalizeProductName } from "~/lib/product-name";
import type { ReceiptDraft, ReceiptItemDraft } from "~/lib/receipt-draft";
import { subcategoryKey } from "~/lib/receipt-taxonomy";

/** A product on one of the user's other receipts, and what it is filed as. */
export interface ItemElsewhere {
	receiptId: string;
	productId: string;
	rawName: string;
	/** What it is filed as, see `product-filing.ts`. */
	productKey: string;
}

/**
 * The other receipts that have each item: by the item's name key, then by the
 * key of the product it is filed as there. Sent to the browser, which has to
 * count again as the fields change.
 */
export type SameItems = Record<string, Record<string, string[]>>;

/** `elsewhere` narrowed to the items named on one receipt. */
export function findSameItems(
	names: string[],
	elsewhere: ItemElsewhere[],
): SameItems {
	const keys = new Set(names.map(normalizeProductName));
	// A name with no letters or digits identifies nothing.
	keys.delete("");
	const found: SameItems = {};
	for (const { rawName, productKey, receiptId } of elsewhere) {
		const key = normalizeProductName(rawName);
		if (!keys.has(key)) continue;
		found[key] ??= {};
		const byProduct = found[key];
		byProduct[productKey] ??= [];
		// Two spellings of one name on one receipt are two rows.
		if (!byProduct[productKey].includes(receiptId)) {
			byProduct[productKey].push(receiptId);
		}
	}
	return found;
}

/**
 * How many other receipts have this item filed differently from how the edit
 * now files it. 0 unless the edit changed that: an item left as it was isn't a
 * fix to pass on, and neither is one that was added by hand or given another
 * name, which is no longer the item the other receipts have. Nor is moving a
 * product the account added: it has one home, so every receipt follows anyway.
 *
 * `added` is what the account has added, to tell one of those.
 */
export function otherReceiptsToChange(
	saved: ReceiptItemDraft | undefined,
	edited: ReceiptItemDraft,
	sameItems: SameItems,
	added: AddedNames = {},
): number {
	if (!saved) return 0;
	const key = normalizeProductName(edited.item.rawName);
	if (key !== normalizeProductName(saved.item.rawName)) return 0;
	const filedAs = (item: ExtractedReceiptItem) =>
		productKeyOf(item, (nameKey) =>
			Object.values(added).some((names) =>
				names.some((name) => subcategoryKey(name) === nameKey),
			),
		);
	const now = filedAs(edited.item);
	if (now === null || now === filedAs(saved.item)) return 0;

	const receiptIds = Object.entries(sameItems[key] ?? {}).flatMap(
		([productKey, ids]) => (productKey === now ? [] : ids),
	);
	return new Set(receiptIds).size;
}

export interface ChangesElsewhere {
	/** On how many other receipts each item could change too, by the item's id. */
	offers: Map<number, number>;
	/** What becomes of those receipts, as the save bar says it, by the item's id. */
	notes: Map<number, string>;
	/** The positions of the items whose change the other receipts take. */
	positions: number[];
}

/**
 * What an edit offers to change on the user's other receipts, and what the
 * user has said so far.
 *
 * Other receipts take one answer per item name. So where this receipt has the
 * same item twice, the lower of two ticked ones decides, and the other says
 * nothing about them rather than something untrue.
 */
export function changesElsewhere(
	saved: ReceiptDraft,
	edited: ReceiptDraft,
	sameItems: SameItems,
	added: AddedNames = {},
): ChangesElsewhere {
	const savedById = new Map(saved.items.map((entry) => [entry.id, entry]));
	const nameKey = (entry: ReceiptItemDraft) =>
		normalizeProductName(entry.item.rawName);
	const offers = new Map<number, number>();
	const deciding = new Map<string, number>();
	for (const entry of edited.items) {
		const receiptCount = otherReceiptsToChange(
			savedById.get(entry.id),
			entry,
			sameItems,
			added,
		);
		if (receiptCount === 0) continue;
		offers.set(entry.id, receiptCount);
		if (entry.changeElsewhere) deciding.set(nameKey(entry), entry.id);
	}

	const notes = new Map<number, string>();
	const positions: number[] = [];
	for (const [position, entry] of edited.items.entries()) {
		const receiptCount = offers.get(entry.id);
		if (receiptCount === undefined) continue;
		const receipts = describeCount(receiptCount, "other receipt");
		const decider = deciding.get(nameKey(entry));
		if (decider === undefined) notes.set(entry.id, `${receipts} not changed`);
		if (decider !== entry.id) continue;
		notes.set(entry.id, `also in ${receipts}`);
		positions.push(position);
	}
	return { offers, notes, positions };
}
