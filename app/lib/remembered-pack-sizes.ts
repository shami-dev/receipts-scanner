/**
 * Sizes remembered from earlier purchases. Many receipts print none — `QUEIJO
 * COTTAGE` — so once someone has typed 180 g, the next scan of it starts out
 * with that instead of asking again.
 *
 * Nothing new is stored: the sizes are the ones already typed on this
 * account's saved items (`receipt_items.pack_size`), looked up when a review
 * opens. One is offered only for the same printed name at the same chain, as
 * two shops can use one short name for different packs.
 */

import type { ExtractedReceipt } from "~/lib/openai.server";
import { takesPackSize } from "~/lib/pack-size";
import { normalizeProductName } from "~/lib/product-name";
import {
	type CategoryId,
	canonicalizeSubcategory,
	type SUBCATEGORIES_BY_CATEGORY,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import { chainKeyOf } from "~/lib/store-chain";

/** `subcategories` ids for a category's names — a misspelt name fails to compile. */
const subcategoryIds = <C extends CategoryId>(
	category: C,
	names: readonly (typeof SUBCATEGORIES_BY_CATEGORY)[C][number][],
) => names.map((name) => subcategoryIdFor(category, name));

/**
 * Fresh food that stores pack by weight and price by the pack. A `kg` line
 * already carries its weight; it's the same food sold per piece that hides it.
 */
export const VARYING_PACK_SUBCATEGORY_IDS: ReadonlySet<string> = new Set([
	...subcategoryIds("MEAT_SEAFOOD", [
		"Fresh Meat",
		"Fresh Poultry",
		"Fresh Fish & Seafood",
		"Smoked & Salted Fish",
		"Cured & Smoked Meat",
	]),
	...subcategoryIds("PRODUCE", ["Fresh Fruit", "Fresh Vegetables"]),
	...subcategoryIds("DAIRY", ["Cheese"]),
	...subcategoryIds("DELI", ["Sliced Meats & Cheeses"]),
]);

/** A saved item whose size someone typed, or cleared (`""`). */
export interface TypedPackSize {
	productName: string;
	storeName: string;
	storeAddress: string | null;
	packSize: string;
	quantity: number;
	/** `null` on a row saved before the breakdown was stored. */
	grossPriceCents: number | null;
}

type Line = ExtractedReceipt["receipt"]["items"][number];

const packPriceCents = (grossPriceCents: number, quantity: number | null) =>
	Math.round(grossPriceCents / (quantity || 1));

/**
 * Whether this is fresh food that stores pack by weight, so that the next pack
 * may well hold a different amount.
 */
function mayVaryInWeight(item: Line): boolean {
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	return (
		subcategory !== null &&
		VARYING_PACK_SUBCATEGORY_IDS.has(
			subcategoryIdFor(item.category, subcategory),
		)
	);
}

/**
 * The extraction with `knownPackSize` on every item that has one. `typed` is
 * newest first, so the latest answer wins.
 *
 * Food that may vary in weight has to cost the same per pack as well. A fixed
 * pack keeps its price between visits; packs priced by weight almost never
 * land on the same cent twice, so an equal price means an equal pack.
 */
export function withRememberedPackSizes(
	extracted: ExtractedReceipt,
	typed: TypedPackSize[],
): ExtractedReceipt {
	if (typed.length === 0) return extracted;
	const chainKey = chainKeyOf(extracted.store.name, extracted.store.address);
	const byProduct = new Map<string, TypedPackSize[]>();
	for (const row of typed) {
		if (chainKeyOf(row.storeName, row.storeAddress) !== chainKey) continue;
		const key = normalizeProductName(row.productName);
		if (key === "") continue;
		byProduct.set(key, [...(byProduct.get(key) ?? []), row]);
	}

	const items = extracted.receipt.items.map((item) => {
		if (!takesPackSize(item) || item.packSize !== undefined) return item;
		const productKey = normalizeProductName(item.rawName);
		const varies = mayVaryInWeight(item);
		const last = byProduct
			.get(productKey)
			?.find(
				(row) =>
					!varies ||
					(row.grossPriceCents !== null &&
						packPriceCents(row.grossPriceCents, row.quantity) ===
							packPriceCents(item.grossPriceCents, item.quantity)),
			);
		return last
			? {
					...item,
					knownPackSize: {
						size: last.packSize,
						lastTime: { productKey, chainKey },
					},
				}
			: item;
	});
	return { ...extracted, receipt: { ...extracted.receipt, items } };
}
