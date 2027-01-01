/**
 * Monthly per-store price points for one product — the "Price history" data
 * layer behind `/prices` (`price-history-cards.ts` turns it into the page's
 * cards).
 *
 * Pure and separately tested, the way `category-breakdown.ts` and
 * `store-chain.ts` are: the userId-scoped query
 * (`getPriceHistoryPurchasesForUser` in `receipts.server.ts`) hands back raw
 * purchase lines, already restricted to rows this module can trust — see
 * that function's own docstring for exactly what it excludes and why. This
 * file only grasps what to do with lines that passed that gate.
 */

import { mayCountSingles, packSizeFrom } from "~/lib/pack-size";
import type { PackSize } from "~/lib/product-name";
import {
	type CategoryId,
	NOT_FOOD_SUBCATEGORY,
	type SUBCATEGORIES_BY_CATEGORY,
	subcategoryIdFor,
} from "~/lib/receipt-taxonomy";
import type { ReconciliationUnit } from "~/lib/reconciliation";
import { chainKeyOf, chainOf } from "~/lib/store-chain";

/** How a line was sold — the extraction contract's own `UNITS`. */
export type PriceHistoryUnit = ReconciliationUnit;

/**
 * One receipt line eligible for price history: the query has already thrown
 * out anything this module could not price correctly (no printed breakdown,
 * or a `kg` or `l` line with no printed amount).
 */
export interface PriceHistoryPurchase {
	/**
	 * `receipt_items.product_id` — the specific real-world product (loose
	 * tomatoes by weight, a 250g bag of coffee, a 1kg bag of the same coffee),
	 * not the coarser `product_types` row those all share ("Produce", "Coffee").
	 * That distinction is exactly what price history has to keep: a 250g bag
	 * and a 1kg bag of the same coffee are two different prices to track, not
	 * one average of both.
	 */
	productId: string;
	/** The printed name behind `productId` — the card's title. */
	productName: string;
	/** What the product is ("Olive oil"), as review and receipt pages title it. */
	productTypeName: string;
	/** `subcategories.id` — says whether this is fresh food sold in packs of varying weight. */
	subcategoryId: string;
	/** Two prices for one product on one receipt are two packs, not a price change. */
	receiptId: string;
	/** The store name as confirmed at review — folded onto its chain here, the same way "By store" does. */
	storeName: string;
	storeAddress: string | null;
	transactionDate: Date;
	unit: PriceHistoryUnit;
	/** The printed amount to divide by: a weight for `kg`, a volume for `l`, a count for `pieces` — `1` when the receipt printed no count, same reading `receipt_items.quantity` has always had. */
	quantity: number;
	/**
	 * The pack size a person typed for this line, `""` when they cleared the one
	 * in the name, `null` to read the name. Per purchase, not per product: two
	 * packs of one product can hold different amounts.
	 */
	packSize: string | null;
	/**
	 * The price per kg, per litre or per item the receipt prints — `null` when
	 * it isn't known, as for a discounted line, whose saved unit price is a net
	 * one. Used over `grossPriceCents / quantity` where the two agree: see
	 * `fitsLine`.
	 */
	printedUnitPriceCents: number | null;
	grossPriceCents: number;
	/** The line's whole discount, including any loyalty-card slice. */
	discountCents: number;
	/** The loyalty-card-specific slice of `discountCents`, `0` when none applies. */
	loyaltyDiscountCents: number;
}

/** One store-month's price, or `null` when a month has no purchases at all — those are gaps, never filled. */
export interface PriceHistoryPoint {
	monthKey: string;
	unitPriceCents: number;
	/** Purchases the mean was struck over — the no-offer ones this month, or every purchase when the month had only offers. */
	purchaseCount: number;
	/** The cheapest and dearest of those same purchases — equal with one purchase, or several at one price. */
	minUnitPriceCents: number;
	maxUnitPriceCents: number;
	/**
	 * What those same purchases cost per unit once the loyalty-card discount
	 * is taken off too — the price the user actually paid, as opposed to the
	 * in-store price plotted. `null` when none of them had a card discount.
	 */
	cardUnitPriceCents: number | null;
	/**
	 * True when every purchase this month was a general offer, `false` the
	 * moment at least one no-offer purchase exists. A hollow point: drawn but
	 * never joined to the line, and skipped when picking the two points
	 * `changePercent` compares.
	 */
	offerOnly: boolean;
}

/** One line of packs bought at one price — a dot on the chart, never joined to the next. */
export interface PackPrice {
	monthKey: string;
	unitPriceCents: number;
}

/**
 * The prices paid for packs whose size varies: by weight, with none on the
 * receipt, or because someone typed different sizes for them. A dearer pack
 * may only be a bigger one, so these are a range and not a trend.
 */
export interface PackPriceRange {
	minCents: number;
	maxCents: number;
	/** Whether the packs are known to differ in size, rather than likely to. */
	sizesDiffer: boolean;
	/** Packs behind the range, regular-price ones only. */
	packCount: number;
	/** In the order they were bought. */
	prices: PackPrice[];
}

export interface StorePriceHistory {
	/** A canonical chain name or a lone store's own confirmed name — `chainOf`'s output. */
	storeName: string;
	/** Ascending by `monthKey`. */
	points: PriceHistoryPoint[];
	/**
	 * Percent change from this store's earliest to its latest *solid*
	 * (non-`offerOnly`) point, rounded to the nearest whole percent — positive
	 * is a price rise. `null` with fewer than two solid points: one purchase,
	 * or a store only ever seen on offer, says nothing about a trend.
	 */
	changePercent: number | null;
	/**
	 * Set when this store's packs look to vary in size — see
	 * `packPriceRange`. `changePercent` is then likely to be pack size rather
	 * than price, and shouldn't be shown.
	 */
	packRange: PackPriceRange | null;
}

export interface ProductPriceHistory {
	productId: string;
	productName: string;
	productTypeName: string;
	/**
	 * The size of the packs behind the headline store's price (`quotedPoint`),
	 * typed or read off the printed name, for quoting a price per kg or per litre
	 * beside the price per item. See `quotedPackSize` for when there is none.
	 */
	packSize: PackSize | null;
	/** Shared by every purchase folded into this history — see `PriceHistoryPurchase.productId`'s doc for why a product's unit never varies within one of these. */
	unit: PriceHistoryUnit;
	/** Ranked by total spend at that store on this product, largest first — the first entry is the chart's headline line. */
	stores: StorePriceHistory[];
	/** Every purchase behind this history, offers included. */
	purchaseCount: number;
	/** What those purchases actually cost — every discount off, the loyalty-card one too. */
	spentCents: number;
}

/** The general (non-loyalty) discount taken off a line — what an in-store, non-card price still reflects. */
export function openDiscountCents(p: PriceHistoryPurchase): number {
	return p.discountCents - p.loyaltyDiscountCents;
}

/** Whether any of that discount came from something other than a loyalty card. */
export function isOffer(p: PriceHistoryPurchase): boolean {
	return openDiscountCents(p) > 0;
}

/** How far `unitPriceCents` × the amount lands from the line's cost before any card discount. */
function centsOff(unitPriceCents: number, p: PriceHistoryPurchase): number {
	const lineCents = p.grossPriceCents - openDiscountCents(p);
	return Math.abs(unitPriceCents * p.quantity - lineCents);
}

/**
 * Whether a line's own printed price comes to its total, give or take the cent
 * a till rounds or cuts off. A misread price, or one left behind by an edit,
 * doesn't.
 */
const fitsLine = (unitPriceCents: number, p: PriceHistoryPurchase) =>
	centsOff(unitPriceCents, p) < 1;

/**
 * The price anyone walking in pays for this purchase: the printed price per
 * unit where it fits the line, otherwise the gross price minus every discount
 * but the loyalty-card one, divided by the printed amount. The line total is
 * already rounded to the cent, so dividing a small weight back out misses the
 * shelf price: 0.514 kg at €2.99 is €1.54, which divides back to €3.00 a kilo,
 * and next to a visit that divides to €2.99 that's a change that never happened.
 *
 * Rounded to the cent — this is itself a plotted figure, not an intermediate
 * one, so it is rounded once here rather than carrying fractional cents into
 * the monthly mean.
 */
export function unitPriceCentsOf(p: PriceHistoryPurchase): number {
	const printed = p.printedUnitPriceCents;
	if (printed !== null && fitsLine(printed, p)) return printed;
	return Math.round((p.grossPriceCents - openDiscountCents(p)) / p.quantity);
}

/** The same, with the loyalty-card discount also taken off — what the user paid. */
function cardUnitPriceCentsOf(p: PriceHistoryPurchase): number {
	if (p.discountCents === 0) return unitPriceCentsOf(p);
	return Math.round((p.grossPriceCents - p.discountCents) / p.quantity);
}

/**
 * One store's purchases, each regular-price line with no known printed price
 * given the one the store printed nearest to that day, if it rounds to this
 * line's total. A line with a card discount is the usual case: its price
 * before the card can only be divided out, and would land a cent or two off
 * its neighbours'. Stricter than `fitsLine`, and by date, because a small
 * weight's total fits many prices and an old one would hide a real change.
 */
export function withPrintedPrices(
	purchases: PriceHistoryPurchase[],
): PriceHistoryPurchase[] {
	const printed = purchases.flatMap((p) => {
		const cents = p.printedUnitPriceCents;
		return cents !== null && fitsLine(cents, p)
			? [{ cents, at: p.transactionDate.getTime() }]
			: [];
	});
	return purchases.map((p) => {
		if (p.printedUnitPriceCents !== null || isOffer(p)) return p;
		const at = p.transactionDate.getTime();
		const [nearest] = [...printed].sort(
			(a, b) =>
				Math.abs(a.at - at) - Math.abs(b.at - at) ||
				centsOff(a.cents, p) - centsOff(b.cents, p),
		);
		return nearest !== undefined && centsOff(nearest.cents, p) <= 0.5
			? { ...p, printedUnitPriceCents: nearest.cents }
			: p;
	});
}

function mean(values: number[]): number {
	return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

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

export const NOT_FOOD_ID = subcategoryIdFor("OTHER", NOT_FOOD_SUBCATEGORY);

/**
 * Whether two purchases were at one shelf price. Dividing a multi-pack line
 * can land a cent away from the single price, so those get a cent's grace.
 */
function samePrice(a: PriceHistoryPurchase, b: PriceHistoryPurchase): boolean {
	const apart = Math.abs(unitPriceCentsOf(a) - unitPriceCentsOf(b));
	return apart === 0 || (apart === 1 && (a.quantity > 1 || b.quantity > 1));
}

/** Whether one receipt has the product at two prices. */
const twoPricesOnOneReceipt = (purchases: PriceHistoryPurchase[]) =>
	purchases.some((p, i) =>
		purchases
			.slice(i + 1)
			.some((q) => q.receiptId === p.receiptId && !samePrice(p, q)),
	);

/** How many purchases share their price with another. Several packs on one line do. */
const repeatedPrices = (purchases: PriceHistoryPurchase[]) =>
	purchases.filter(
		(p) => p.quantity > 1 || purchases.some((q) => q !== p && samePrice(p, q)),
	).length;

/**
 * Whether one product's 1 kg lines at one store are packs nobody weighed.
 *
 * A single line can't be told from a real kilo. Two or more can: scales almost
 * never land on 1.000 kg twice, so either the pack really holds a kilo, and its
 * price settles, or the price follows a weight the receipt doesn't give. Half
 * the prices repeating isn't settled yet, as two packs can cost the same by
 * chance. Two of three is: a real kilo often costs the same twice and then
 * rises, which is worth showing.
 */
function areUnweighedPacks(oneKiloLines: PriceHistoryPurchase[]): boolean {
	const regular = oneKiloLines.filter((p) => !isOffer(p));
	if (regular.length < 2) return false;
	return (
		twoPricesOnOneReceipt(regular) ||
		repeatedPrices(regular) * 2 <= regular.length
	);
}

/**
 * The purchases without the packs a receipt sold as 1 kg and never weighed.
 *
 * Froiz prints `1,000  6,21  6,21` for a pack of turkey steak whose weight is
 * only on its own label. The price of the pack then passes for a price per kg,
 * and a bigger pack for a dearer one. With no weight there is no price to
 * follow or compare, so these are left out rather than shown as unknown.
 *
 * Lines with any other weight stay, so a pack whose weight was typed counts.
 */
export function withoutUnweighedPacks(
	purchases: PriceHistoryPurchase[],
): PriceHistoryPurchase[] {
	const oneKiloLines = new Map<string, PriceHistoryPurchase[]>();
	for (const p of purchases) {
		if (p.unit !== "kg" || p.quantity !== 1) continue;
		const key = `${p.productId}:${chainKeyOf(p.storeName, p.storeAddress)}`;
		const lines = oneKiloLines.get(key);
		if (lines) lines.push(p);
		else oneKiloLines.set(key, [p]);
	}
	const unweighed = new Set(
		[...oneKiloLines.values()].filter(areUnweighedPacks).flat(),
	);
	return purchases.filter((p) => !unweighed.has(p));
}

/** Whether two packs hold the same amount, however each size is written. */
const sameSize = (a: PackSize, b: PackSize) =>
	a.per === b.per &&
	a.totalInBaseUnit === b.totalInBaseUnit &&
	a.drained === b.drained;

/**
 * One store's prices as a range, when its packs look to vary in size — `null`
 * when they don't, or when nothing says so.
 *
 * Only for items sold per piece. Packs of one known size are a fixed pack,
 * whatever their price does, and packs of different known sizes do vary. Where
 * the size of some isn't known, or is only a count (four chicken fillets can
 * weigh anything), packs vary when either
 *
 * - one receipt has the product at two regular prices, whatever it is; or
 * - it's fresh food (`VARYING_PACK_SUBCATEGORY_IDS`) and fewer than half its
 *   purchases share a price with another. A fixed pack keeps its shelf price
 *   for a while; packs priced by weight almost never repeat one to the cent.
 *   Two packs bought together at one price count as a repeat.
 *
 * The second test errs towards the range: a fixed pack bought twice, either
 * side of a real price rise, reads as varying until a price repeats. That's
 * the cheaper mistake — a range is still true of it, a percentage on a
 * varying pack isn't.
 */
function packPriceRange(
	purchases: PriceHistoryPurchase[],
): PackPriceRange | null {
	const regular = purchases
		.filter((p) => !isOffer(p))
		.sort((a, b) => a.transactionDate.getTime() - b.transactionDate.getTime());
	const [first] = regular;
	if (first === undefined || first.unit !== "pieces") return null;
	if (regular.every((p) => samePrice(p, first))) return null;

	const sizes = regular.map((p) => packSizeFrom(p.productName, p.packSize));
	const known = sizes.filter((size) => size !== null);
	const sizesDiffer = known.some((size) => !sameSize(size, known[0]));
	const measured = known.filter((size) => size.per !== "piece");
	if (!sizesDiffer && measured.length === sizes.length) return null;

	const freshAndNeverSettles =
		VARYING_PACK_SUBCATEGORY_IDS.has(first.subcategoryId) &&
		repeatedPrices(regular) * 2 < regular.length;
	if (
		!sizesDiffer &&
		!twoPricesOnOneReceipt(regular) &&
		!freshAndNeverSettles
	) {
		return null;
	}

	const prices = regular.map((p) => ({
		monthKey: monthKeyOf(p.transactionDate),
		unitPriceCents: unitPriceCentsOf(p),
	}));
	const cents = prices.map((p) => p.unitPriceCents);
	return {
		minCents: Math.min(...cents),
		maxCents: Math.max(...cents),
		sizesDiffer,
		packCount: regular.reduce((sum, p) => sum + p.quantity, 0),
		prices,
	};
}

/** The month a store's price is quoted from: its latest regular one, or its latest offer when it has no other. */
export function quotedPoint(store: StorePriceHistory): PriceHistoryPoint {
	const regular = store.points.filter((p) => !p.offerOnly);
	const from = regular.length > 0 ? regular : store.points;
	return from[from.length - 1];
}

/**
 * The size to work the headline price per kg or per litre out by: the one that
 * every pack behind that price holds. Not the product's other packs, whose
 * sizes say nothing about these — a typed size is one pack's own.
 *
 * None where those packs differ or one isn't known, or where the store's price
 * is a range. A receipt that counts six of a `6X1.5L` may be charging per
 * bottle rather than per six-pack, so one of those leaves none either. Nor for
 * anything but food: a `SACOS LIXO 30L` is what the bag holds.
 */
function quotedPackSize(
	purchases: PriceHistoryPurchase[],
	headline: { history: StorePriceHistory; purchases: PriceHistoryPurchase[] },
): PackSize | null {
	const [{ unit, subcategoryId }] = purchases;
	if (unit !== "pieces" || subcategoryId === NOT_FOOD_ID) return null;
	if (headline.history.packRange !== null) return null;

	const { monthKey, offerOnly } = quotedPoint(headline.history);
	const [size, ...others] = headline.purchases
		.filter(
			(p) =>
				monthKeyOf(p.transactionDate) === monthKey &&
				(offerOnly || !isOffer(p)),
		)
		.map((p) => packSizeFrom(p.productName, p.packSize));
	if (!size || others.some((other) => !other || !sameSize(size, other))) {
		return null;
	}
	return purchases.some((p) => mayCountSingles(size, p.quantity)) ? null : size;
}

/** A purchase's calendar month as a `YYYY-MM` key, in local time. */
const monthKeyOf = (date: Date): string =>
	`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** Ascending `monthKey`, ties broken by nothing further — `monthKeyOf` is already unique per bucket. */
function byMonthKey(a: PriceHistoryPoint, b: PriceHistoryPoint): number {
	return a.monthKey.localeCompare(b.monthKey);
}

/**
 * One store's purchases of one product, folded into monthly points.
 *
 * A month with only general-offer purchases still gets a point — the plan
 * calls it hollow rather than absent, so the chart shows *something* was
 * bought, just not at the regular price — struck from the offer purchases
 * themselves instead of being left out.
 */
function buildStoreHistory(
	storeName: string,
	storePurchases: PriceHistoryPurchase[],
): StorePriceHistory {
	const purchases = withPrintedPrices(storePurchases);
	const byMonth = new Map<string, PriceHistoryPurchase[]>();
	for (const p of purchases) {
		const key = monthKeyOf(p.transactionDate);
		const bucket = byMonth.get(key);
		if (bucket) bucket.push(p);
		else byMonth.set(key, [p]);
	}

	const points = [...byMonth.entries()]
		.map(([monthKey, monthPurchases]): PriceHistoryPoint => {
			const noOffer = monthPurchases.filter((p) => !isOffer(p));
			const priced = noOffer.length > 0 ? noOffer : monthPurchases;
			const unitPrices = priced.map(unitPriceCentsOf);
			return {
				monthKey,
				unitPriceCents: mean(unitPrices),
				purchaseCount: priced.length,
				minUnitPriceCents: Math.min(...unitPrices),
				maxUnitPriceCents: Math.max(...unitPrices),
				cardUnitPriceCents: priced.some((p) => p.loyaltyDiscountCents > 0)
					? mean(priced.map(cardUnitPriceCentsOf))
					: null,
				offerOnly: noOffer.length === 0,
			};
		})
		.sort(byMonthKey);

	const solid = points.filter((point) => !point.offerOnly);
	const first = solid[0];
	const last = solid[solid.length - 1];
	const changePercent =
		solid.length >= 2 && first.unitPriceCents > 0
			? Math.round(
					((last.unitPriceCents - first.unitPriceCents) /
						first.unitPriceCents) *
						100,
				)
			: null;

	return {
		storeName,
		points,
		changePercent,
		packRange: packPriceRange(purchases),
	};
}

/** A store's total spend on this product, across every purchase — how `buildPriceHistory` ranks its lines. */
function totalSpentCents(purchases: PriceHistoryPurchase[]): number {
	return purchases.reduce(
		(sum, p) => sum + (p.grossPriceCents - openDiscountCents(p)),
		0,
	);
}

/**
 * Every product with enough history to chart, each with one price line per
 * store it was bought at.
 *
 * Grouped by `productId` *and* `unit` — the specific product, pack size and
 * all — never by the coarser product type: a 250g bag of coffee and a 1kg
 * bag are two different things to price, and merging them would average two
 * unrelated prices into one meaningless line. `unit` rides along in the key
 * too, not just implied by `productId`: a product's unit is in practice
 * always the same, but the two are independent facts on the row, and a mixed
 * bucket would silently average a €/kg figure with a €/item one. A product
 * needs purchases in at least two distinct calendar months — anywhere, not
 * necessarily the same store — to appear at all; a single month is a price,
 * not yet a history. Products are returned in the order their purchases
 * first appear; `rankPriceHistoryBySpend` puts them in `/prices`'s order.
 */
export function buildPriceHistory(
	purchases: PriceHistoryPurchase[],
): ProductPriceHistory[] {
	const byProduct = new Map<string, PriceHistoryPurchase[]>();
	for (const p of purchases) {
		const key = `${p.productId}:${p.unit}`;
		const bucket = byProduct.get(key);
		if (bucket) bucket.push(p);
		else byProduct.set(key, [p]);
	}

	const result: ProductPriceHistory[] = [];
	for (const productPurchases of byProduct.values()) {
		const productId = productPurchases[0].productId;
		const monthsSeen = new Set(
			productPurchases.map((p) => monthKeyOf(p.transactionDate)),
		);
		if (monthsSeen.size < 2 || productPurchases.length === 0) continue;

		const byStore = new Map<string, PriceHistoryPurchase[]>();
		for (const p of productPurchases) {
			const key = chainOf(p.storeName, p.storeAddress);
			const bucket = byStore.get(key);
			if (bucket) bucket.push(p);
			else byStore.set(key, [p]);
		}

		const stores = [...byStore.entries()]
			.map(([storeName, storePurchases]) => ({
				history: buildStoreHistory(storeName, storePurchases),
				purchases: storePurchases,
				totalCents: totalSpentCents(storePurchases),
			}))
			.sort((a, b) => b.totalCents - a.totalCents);

		result.push({
			productId,
			productName: productPurchases[0].productName,
			productTypeName: productPurchases[0].productTypeName,
			packSize: quotedPackSize(productPurchases, stores[0]),
			unit: productPurchases[0].unit,
			stores: stores.map((entry) => entry.history),
			purchaseCount: productPurchases.length,
			spentCents: productPurchases.reduce(
				(sum, p) => sum + p.grossPriceCents - p.discountCents,
				0,
			),
		});
	}

	return result;
}

/**
 * `/prices`'s card order: most spent first, so the products that matter most
 * to the budget lead. Ties fall back to the name, so the order is stable
 * between loads.
 */
export function rankPriceHistoryBySpend(
	histories: ProductPriceHistory[],
): ProductPriceHistory[] {
	return [...histories].sort(
		(a, b) =>
			b.spentCents - a.spentCents || a.productName.localeCompare(b.productName),
	);
}
