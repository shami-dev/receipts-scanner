import { dayOf } from "~/lib/insights/period";
import {
	readItem,
	readShelfPrice,
	type SavedLine,
} from "~/lib/insights/read-item";
import { listedProductNamed } from "~/lib/product-list";
import { isNotFood, subcategoryIdFor } from "~/lib/receipt-taxonomy";
import type { ListedItem, ListedReceipt } from "~/lib/receipts-list";
import { buildPriceBook } from "./price-book.server";
import type { PriceBook, Thing } from "./types";

/** Made-up receipts for the tests of this folder. */

export const TODAY = dayOf(new Date("2027-01-01T00:00:00Z"));

/** `product` is its name on the product list, and `cents` what was paid. */
export type Line = {
	product: string;
	printed: string;
	cents: number;
} & Partial<
	Pick<
		SavedLine,
		| "unit"
		| "quantity"
		| "packSize"
		| "unitPriceCents"
		| "grossPriceCents"
		| "discountCents"
	>
>;

export function itemOf({ product, printed, cents, ...rest }: Line): ListedItem {
	const listed = listedProductNamed(product);
	if (!listed) throw new Error(`${product} isn't on the list`);
	const line: SavedLine = {
		rawName: printed,
		productName: listed.name,
		subcategoryId: subcategoryIdFor(listed.category, listed.subcategory),
		isFood: !isNotFood(listed),
		unit: "pieces",
		quantity: 1,
		quantityPrinted: rest.quantity ?? null,
		packSize: null,
		unitPriceCents: cents,
		totalPriceCents: cents,
		grossPriceCents: cents + (rest.discountCents ?? 0),
		discountCents: null,
		...rest,
	};
	return {
		...readItem(line),
		productTypeId: listed.id,
		price: readShelfPrice(line),
	};
}

/** A weight off a scale, with the price per kilo printed beside it. */
export const weighed = (
	product: string,
	printed: string,
	grams: number,
	rate: number,
): Line => ({
	product,
	printed,
	cents: Math.round((grams * rate) / 1000),
	unit: "kg",
	quantity: grams / 1000,
	unitPriceCents: rate,
});

export function bought(
	date: string,
	store: string,
	...lines: Line[]
): ListedReceipt {
	const items = lines.map(itemOf);
	return {
		id: `${date} ${store}`,
		day: dayOf(new Date(`${date}T00:00:00Z`)),
		at: Date.parse(`${date}T12:00:00Z`),
		store,
		storeName: store.toUpperCase(),
		storeAddress: null,
		currency: "EUR",
		paidCents: items.reduce((all, { cents }) => all + cents, 0),
		depositCents: 0,
		items,
	};
}

/** `receipts` oldest first, as they are read. */
export const bookOf = (...receipts: ListedReceipt[]): PriceBook =>
	buildPriceBook(receipts, TODAY);

export function thingIn({ things }: PriceBook, name: string): Thing {
	const thing = things.find((one) => one.name === name);
	if (!thing) {
		throw new Error(`No ${name} among ${things.map((one) => one.name)}`);
	}
	return thing;
}

/** One product in several sizes and stores. */
export const COCONUT_MILK = [
	bought("2026-10-28", "Lantern", {
		product: "Coconut milk",
		printed: "COCONUT MILK 400ML",
		cents: 179,
	}),
	bought(
		"2026-11-14",
		"Saffron",
		{ product: "Coconut milk", printed: "COCONUT MILK 250ML", cents: 159 },
		{ product: "Coconut milk", printed: "COCONUT MILK 400ML", cents: 249 },
	),
	bought("2026-12-05", "Lantern", {
		product: "Coconut milk",
		printed: "COCONUT MILK 1L",
		cents: 379,
	}),
];
