import { foodPicture } from "~/lib/foods";
import { groupBy, median, sum } from "~/lib/insights/amounts";
import { groupOf, repeatsIn } from "~/lib/insights/scope";
import type { Amount } from "~/lib/insights/types";
import { listedProduct } from "~/lib/product-list";
import { withZeros } from "~/lib/product-name";
import {
	CATEGORY_DISPLAY_NAMES,
	subcategoryById,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import type { ListedItem, ListedReceipt } from "~/lib/receipts-list";
import { VARYING_PACK_SUBCATEGORY_IDS } from "~/lib/remembered-pack-sizes";
import { capitals, type Kind, kindOf } from "./kinds";
import type {
	Article,
	PriceBook,
	PriceReceipt,
	Purchase,
	Thing,
} from "./types";

/**
 * Reads the prices out of the receipts. What it makes sure of:
 *
 * - A price is the full one, before any offer or card discount.
 * - One article is one thing: the same printed name, size and store.
 * - What can't be one is marked, and is never compared: a pack whose weight
 *   isn't printed, and two prices for one name on one day.
 * - A receipt saved twice counts once.
 */

/** An item with everything about it that a price depends on. */
interface Sold {
	item: ListedItem;
	receipt: PriceReceipt;
	kind: Kind | null;
	plain: string;
	size: number | null;
	unit: Amount["unit"];
	purchase: Purchase;
}

/** Any two of these are the same food, whatever the store calls it. */
const ALIKE: ReadonlySet<string> = new Set([
	subcategoryIdFor("PRODUCE", "Fresh Fruit"),
	subcategoryIdFor("PRODUCE", "Fresh Vegetables"),
	subcategoryIdFor("MEAT_SEAFOOD", "Fresh Poultry"),
	subcategoryIdFor("MEAT_SEAFOOD", "Fresh Fish & Seafood"),
]);
const EGGS = subcategoryIdFor("DAIRY", "Eggs");

/** An offer of a few weeks before or after is the same offer. */
const OFFER_DAYS = 31;

/** `receipts` oldest first. */
export function buildPriceBook(
	receipts: readonly ListedReceipt[],
	today: number,
): PriceBook {
	const repeats = repeatsIn(receipts);
	const all = receipts.filter(({ id }) => !repeats.has(id));
	const sold = all.flatMap((receipt) => {
		const { id, day, store, storeAddress } = receipt;
		const ours: PriceReceipt = { id, day, store, address: storeAddress };
		return receipt.items.flatMap((item) => readSold(item, ours) ?? []);
	});
	const spent = [...groupBy(all, ({ store }) => store)].map(([name, own]) => ({
		name,
		trips: own.length,
		cents: sum(own, ({ paidCents }) => paidCents),
	}));
	return {
		today,
		stores: spent
			.sort((a, b) => b.cents - a.cents)
			.map(({ name, trips }) => ({ name, trips })),
		things: [...groupBy(sold, keyOf)]
			.map(([key, own]) => thingOf(key, own))
			.sort((a, b) => a.name.localeCompare(b.name)),
	};
}

const keyOf = ({ item, kind }: Sold): string =>
	kind ? `${item.productTypeId}.${kind.id}` : item.productTypeId;

function readSold(item: ListedItem, receipt: PriceReceipt): Sold | null {
	const { amount, isLoose, isOffer, packs, cents, price } = item;
	// What was taken back or given for free has no price.
	if (price.fullCents <= 0 || cents < 0) return null;
	if (isLoose && !amount) return null;
	const weight = isLoose && amount ? amount.value : 0;
	const each = (whole: number) =>
		Math.round(isLoose ? (whole / weight) * 1000 : whole / packs);
	return {
		item,
		receipt,
		kind: item.isFood
			? kindOf(item.name, item.printed, item.subcategoryId)
			: null,
		// Off the food list a size can be what the thing holds: a 30 l bin bag.
		plain: item.isFood
			? plainName(item.printed) + (price.isDrained ? " DRAINED" : "")
			: capitals(item.printed).trim(),
		size:
			isLoose || !amount || !item.isFood
				? null
				: Math.round(amount.value / packs),
		unit: amount?.unit ?? "g",
		purchase: {
			receipt,
			full: price.printedRate ?? each(price.fullCents),
			paid: isOffer ? each(cents) : (price.printedRate ?? each(cents)),
			weight,
			isOffer,
		},
	};
}

const SIZES =
	/(?:\d+\s*X\s*)?\d+(?:[.,]\d+)?\s*(?:KGS?|GRS?|G|ML|CL|LTS?|L|UNI?D?|PCS)\b|\bKG\b/g;

/** "MANTEIGA S/SAL 250G" and "Manteiga s/sal 125 g" are one name. */
const plainName = (printed: string): string =>
	withZeros(capitals(printed))
		.replace(SIZES, " ")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

/* ---------- Articles ---------- */

function articlesOf(sold: readonly Sold[]): Article[] {
	const byName = groupBy(sold, ({ receipt, item, plain }) =>
		[receipt.store, item.isLoose, plain].join("|"),
	);
	return [...byName.values()].flatMap((own) => {
		const sizes = new Set(own.map(({ size }) => size).filter(Boolean));
		return sizes.size > 1
			? [...groupBy(own, ({ size }) => size).values()].map(articleOf)
			: [articleOf(own)];
	});
}

function articleOf(own: readonly Sold[]): Article {
	const last = own[own.length - 1];
	const { item, receipt, plain } = last;
	const sized = own.filter(({ size }) => size !== null).at(-1) ?? last;
	const { isLoose } = item;
	const list = own.map(({ purchase }) => purchase);
	const purchases = withOffersFilledIn(
		isLoose ? withShelfRates(list) : withSinglePacks(list),
	);
	const prices = new Set(purchases.map(({ full }) => full)).size;
	return {
		store: receipt.store,
		printed: item.printed,
		plain,
		isLoose,
		size: sized.size,
		unit: sized.unit,
		isUnweighed:
			!isLoose &&
			(own.some(({ item }) => item.isUnweighed) ||
				// A new price nearly every time: sold by weight, and the receipt
				// doesn't say so.
				(sized.size === null &&
					VARYING_PACK_SUBCATEGORY_IDS.has(item.subcategoryId) &&
					prices > 1 + purchases.length / 3)),
		isMixedUp: purchases.some(
			({ receipt: { day }, full }, at) =>
				at > 0 &&
				day === purchases[at - 1].receipt.day &&
				Math.abs(full - purchases[at - 1].full) > 2,
		),
		purchases,
	};
}

/**
 * Divided back out of a rounded total, a price per kilo lands a cent or two
 * beside the one on the shelf. The nearest visit that printed it knows.
 */
function withShelfRates(list: Purchase[]): Purchase[] {
	const regular = list.filter(({ isOffer }) => !isOffer);
	return list.map((purchase) => {
		if (!purchase.isOffer) return purchase;
		const { weight, full, receipt } = purchase;
		const cents = (rate: number) => (rate * weight) / 1000;
		const [same] = regular
			.filter((other) => Math.abs(cents(other.full) - cents(full)) < 1.1)
			.sort(
				(a, b) =>
					Math.abs(a.receipt.day - receipt.day) -
					Math.abs(b.receipt.day - receipt.day),
			);
		return same ? { ...purchase, full: same.full } : purchase;
	});
}

/**
 * Two packs sold as one line cost a whole multiple of the usual price, and are
 * brought back to one.
 */
function withSinglePacks(list: Purchase[]): Purchase[] {
	if (list.length < 3) return list;
	const usual = median(list.map(({ full }) => full));
	return list.map((purchase) => {
		const packs = Math.round(purchase.full / usual);
		const isMultiple =
			packs > 1 && Math.abs(purchase.full / usual / packs - 1) < 0.03;
		return isMultiple
			? {
					...purchase,
					full: Math.round(purchase.full / packs),
					paid: Math.round(purchase.paid / packs),
				}
			: purchase;
	});
}

/** A low price that is an offer's on another day is that offer, unprinted. */
function withOffersFilledIn(list: Purchase[]): Purchase[] {
	const offers = list.filter(({ isOffer }) => isOffer);
	return list.map((purchase) => {
		if (purchase.isOffer) return purchase;
		const offer = offers.find(
			({ receipt, paid, full }) =>
				Math.abs(receipt.day - purchase.receipt.day) <= OFFER_DAYS &&
				Math.abs(paid - purchase.full) < 2 &&
				full > purchase.full,
		);
		return offer ? { ...purchase, isOffer: true, full: offer.full } : purchase;
	});
}

/* ---------- Things ---------- */

const lastDay = ({ purchases }: Article): number =>
	purchases[purchases.length - 1].receipt.day;

function thingOf(key: string, own: readonly Sold[]): Thing {
	const { item, kind, unit } = own[own.length - 1];
	const { name, productTypeId, subcategoryId } = item;
	const group = groupOf(item);
	return {
		key,
		name: kind?.name ?? name,
		productTypeId,
		picture: kind?.picture ?? foodPicture(name, group),
		group,
		isKind: kind !== null,
		isAlike:
			item.isFood &&
			(ALIKE.has(subcategoryId) ||
				(subcategoryId === EGGS && unit === "piece")),
		words: wordsFor(item),
		articles: articlesOf(own).sort((a, b) => lastDay(b) - lastDay(a)),
	};
}

/** Its product, where it is filed, and what else people call it. */
function wordsFor({ name, productTypeId, subcategoryId }: ListedItem): string {
	const place = subcategoryById(subcategoryId);
	return [
		name,
		...(place ? [place.name, CATEGORY_DISPLAY_NAMES[place.category]] : []),
		...(listedProduct(productTypeId)?.words ?? []),
	].join(" ");
}
