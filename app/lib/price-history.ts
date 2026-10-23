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

import { monthKeyOf } from "~/lib/date-range";
import type { ReconciliationUnit } from "~/lib/reconciliation";
import { chainOf } from "~/lib/store-chain";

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
	/** The store name as confirmed at review — folded onto its chain here, the same way "By store" does. */
	storeName: string;
	transactionDate: Date;
	unit: PriceHistoryUnit;
	/** The printed amount to divide by: a weight for `kg`, a volume for `l`, a count for `pieces` — `1` when the receipt printed no count, same reading `receipt_items.quantity` has always had. */
	quantity: number;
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
}

export interface ProductPriceHistory {
	productId: string;
	productName: string;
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
function openDiscountCents(p: PriceHistoryPurchase): number {
	return p.discountCents - p.loyaltyDiscountCents;
}

/** Whether any of that discount came from something other than a loyalty card. */
function isOffer(p: PriceHistoryPurchase): boolean {
	return openDiscountCents(p) > 0;
}

/**
 * The price anyone walking in pays for this purchase: the gross price minus
 * every discount but the loyalty-card one, divided by the printed amount.
 * Rounded to the cent — this is itself a plotted figure, not an intermediate
 * one, so it is rounded once here rather than carrying fractional cents into
 * the monthly mean.
 */
function unitPriceCentsOf(p: PriceHistoryPurchase): number {
	return Math.round((p.grossPriceCents - openDiscountCents(p)) / p.quantity);
}

/** The same, with the loyalty-card discount also taken off — what the user paid. */
function cardUnitPriceCentsOf(p: PriceHistoryPurchase): number {
	return Math.round((p.grossPriceCents - p.discountCents) / p.quantity);
}

function mean(values: number[]): number {
	return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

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
	purchases: PriceHistoryPurchase[],
): StorePriceHistory {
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

	return { storeName, points, changePercent };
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
			const key = chainOf(p.storeName);
			const bucket = byStore.get(key);
			if (bucket) bucket.push(p);
			else byStore.set(key, [p]);
		}

		const stores = [...byStore.entries()]
			.map(([storeName, storePurchases]) => ({
				history: buildStoreHistory(storeName, storePurchases),
				totalCents: totalSpentCents(storePurchases),
			}))
			.sort((a, b) => b.totalCents - a.totalCents)
			.map((entry) => entry.history);

		result.push({
			productId,
			productName: productPurchases[0].productName,
			unit: productPurchases[0].unit,
			stores,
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
