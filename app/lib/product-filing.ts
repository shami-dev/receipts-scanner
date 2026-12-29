/**
 * What product an item is filed as.
 *
 * An item holds a category, a subcategory and a product name, and those three
 * decide it, on the page and on Save alike:
 *
 * - **Listed.** The name is on the product list (`product-list.ts`), whichever
 *   subcategory came with it: a listed product has one home.
 * - **Added.** The account has added a product with this name. It has one home
 *   too, which is wherever the account last filed it.
 * - **Old.** Before the list, a product was a name inside a subcategory, shared
 *   by every account. What was saved then stays filed that way until it is
 *   moved to the list, so the same name in another subcategory is another
 *   product.
 *
 * This gives each a key to compare by. The page can work it out as well as the
 * server, and two items with one key are the same product.
 */

import {
	type ListedProduct,
	listedProduct,
	listedProductNamed,
} from "~/lib/product-list";
import { productTypeToSave } from "~/lib/product-type-match";
import {
	type CategoryId,
	canonicalizeSubcategory,
	type HeldSubcategoryName,
	oldProductTypeIdFor,
	subcategoryById,
	subcategoryIdFor,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import type { ScanPick } from "~/lib/scan-pick";

/** The names an account has added and uses, by the id of the subcategory each is in. */
export type AddedNames = Record<string, string[]>;

/** The part of an item that says what it is. */
export interface FiledItem {
	rawName: string;
	category: CategoryId;
	subcategory: string;
	productType: string;
}

/** A stored `product_types` row. */
export interface StoredProduct {
	id: string;
	name: string;
	subcategoryId: string;
	/** The account that added it, or null for a listed or an old one. */
	userId: string | null;
	/** Only on an added one: `subcategoryKey` of its name. */
	nameKey: string | null;
}

/** Whether an id or a key is an old one: made of a subcategory's id and a name. */
export const isOldProductId = (id: string): boolean => id.includes(":");

const ADDED = "added/";

export const addedProductKey = (nameKey: string): string =>
	`${ADDED}${nameKey}`;

/**
 * An item's key with its name and subcategory taken together, or null while no
 * subcategory is picked: the listed product only if the item is in its home,
 * one the account added, or else an old one.
 *
 * `isAdded` says whether the account has added a product with that name key.
 */
export function productKeyOf(
	item: FiledItem,
	isAdded: (nameKey: string) => boolean,
): string | null {
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	if (subcategory === null) return null;
	return keyIn(
		subcategoryIdFor(item.category, subcategory),
		productTypeToSave(item),
		isAdded,
	);
}

function keyIn(
	subcategoryId: string,
	name: string,
	isAdded: (nameKey: string) => boolean,
): string {
	const listed = listedProductNamed(name);
	if (listed && homeIdOf(listed) === subcategoryId) return listed.id;
	const nameKey = subcategoryKey(name);
	return isAdded(nameKey)
		? addedProductKey(nameKey)
		: oldProductTypeIdFor(subcategoryId, name);
}

/**
 * A stored row's key: always the one an item has that is filed as the row says.
 * So an old row can have the key of a listed or an added product, when the name
 * and place are the same.
 */
export function storedProductKey(
	row: StoredProduct,
	isAdded: (nameKey: string) => boolean,
): string {
	if (row.userId !== null) {
		return addedProductKey(row.nameKey ?? subcategoryKey(row.name));
	}
	if (listedProduct(row.id)) return row.id;
	return keyIn(row.subcategoryId, row.name, isAdded);
}

/**
 * The name of the product an item is, or null while it still needs one: the
 * scan found nothing on the list for it, or nothing names it.
 *
 * One saved without a product goes by its printed name. Not when that is a
 * listed product's and the item is filed somewhere else, or nowhere: saving it
 * would then move it to that product's home without a word.
 */
export function productOf(
	item: FiledItem & { scanPick?: ScanPick },
): string | null {
	if (item.scanPick?.productId === null && !item.scanPick.answered) return null;
	const name = productTypeToSave(item);
	if (name === "") return null;
	const listed = listedProductNamed(name);
	if (!listed) return name;
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	if (subcategory === null) return null;
	const isNamed = item.productType.trim() !== "";
	return isNamed ||
		homeIdOf(listed) === subcategoryIdFor(item.category, subcategory)
		? name
		: null;
}

/** The id of the subcategory a listed product lives in. */
export const homeIdOf = (product: ListedProduct): string =>
	subcategoryIdFor(product.category, product.subcategory);

export interface ProductHome {
	category: CategoryId;
	subcategory: HeldSubcategoryName;
}

/**
 * Where the product with this name lives, if it is one with a home of its own:
 * on the list, or added by the account.
 */
export function homeOfProduct(
	name: string,
	added: AddedNames,
): ProductHome | undefined {
	const listed = listedProductNamed(name);
	if (listed) {
		return { category: listed.category, subcategory: listed.subcategory };
	}
	const key = subcategoryKey(name);
	if (key === "") return undefined;
	const found = Object.entries(added).find(([, names]) =>
		names.some((other) => subcategoryKey(other) === key),
	);
	const home = found && subcategoryById(found[0]);
	return home && { category: home.category, subcategory: home.name };
}
