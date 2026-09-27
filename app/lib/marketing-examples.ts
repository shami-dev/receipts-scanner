/**
 * The made-up shopping behind the marketing page's "What you get" panels
 * (`docs/design/marketing.dc.html`). The page mounts the real dashboard and
 * `/prices` components, so the examples go through the same builders a real
 * user's receipts do, not a hand-drawn copy of their output that could drift
 * from what the app actually shows.
 */

import {
	buildPriceHistory,
	type PriceHistoryPurchase,
	rankPriceHistoryBySpend,
} from "~/lib/price-history";
import { buildPricesPage, type PricesPage } from "~/lib/price-history-cards";
import type { DashboardPeriod } from "~/lib/receipts-link";
import {
	buildSubcategoryBreakdown,
	type SubcategoryRow,
} from "~/lib/subcategory-breakdown";
import type { SubcategoryItem } from "~/lib/subcategory-items";

/** The month's whole spend — By category's denominator, so shares read as the dashboard's do. */
const EXAMPLE_MONTH_TOTAL_CENTS = 30_500;

const SUBCATEGORY_SEED: [categoryId: string, name: string, cents: number][] = [
	["MEAT_SEAFOOD", "Fresh Poultry", 4_230],
	["DAIRY", "Milk & Cream", 3_820],
	["PRODUCE", "Fresh Fruit", 3_140],
	["BAKERY", "Bread & Rolls", 2_210],
	["BEVERAGES", "Coffee & Tea", 1_650],
];

export const EXAMPLE_SUBCATEGORY_ROWS: SubcategoryRow[] =
	buildSubcategoryBreakdown(
		SUBCATEGORY_SEED.map(([categoryId, name, totalCents]) => ({
			categoryId,
			categoryName: categoryId,
			subcategoryId: `example-${name}`,
			subcategoryName: name,
			totalCents,
		})),
		EXAMPLE_MONTH_TOTAL_CENTS,
	).rows;

const MILK_AND_CREAM: SubcategoryItem[] = [
	{ id: "example-milk", name: "Milk", totalCents: 2_940, purchaseCount: 28 },
	{ id: "example-cream", name: "Cream", totalCents: 880, purchaseCount: 8 },
];

/**
 * Every row's products, so `SubcategoryList` never fetches — a visitor has no
 * session to call `resources/subcategory-items` as. Only Milk & Cream is
 * filled in; the rest open on the list's own empty state.
 */
export const EXAMPLE_SUBCATEGORY_ITEMS: Record<string, SubcategoryItem[]> =
	Object.fromEntries(
		EXAMPLE_SUBCATEGORY_ROWS.map((row) => [
			row.id,
			row.name === "Milk & Cream" ? MILK_AND_CREAM : [],
		]),
	);

/** Where a product's "View receipt" link points — `/receipts` sends a visitor to sign in. */
export const EXAMPLE_PERIOD: DashboardPeriod = {
	rangeParam: "current-month",
	customFrom: "",
	customTo: "",
};

function oliveOil(
	storeName: string,
	isoDate: string,
	grossPriceCents: number,
	discountCents = 0,
): PriceHistoryPurchase {
	return {
		productId: "example-olive-oil",
		productName: "Extra virgin olive oil",
		storeName,
		transactionDate: new Date(`${isoDate}T12:00:00`),
		unit: "pieces",
		quantity: 1,
		grossPriceCents,
		discountCents,
		loyaltyDiscountCents: 0,
	};
}

/**
 * Six months of one bottle at two stores: up 20% at PINGO DOCE since April,
 * one July bought on offer, and LIDL a little cheaper throughout.
 */
const OLIVE_OIL_PURCHASES: PriceHistoryPurchase[] = [
	oliveOil("PINGO DOCE", "2026-04-11", 499),
	oliveOil("PINGO DOCE", "2026-05-09", 499),
	oliveOil("PINGO DOCE", "2026-06-13", 549),
	oliveOil("PINGO DOCE", "2026-07-11", 549, 70),
	oliveOil("PINGO DOCE", "2026-08-08", 599),
	oliveOil("PINGO DOCE", "2026-09-12", 599),
	oliveOil("LIDL", "2026-04-18", 529),
	oliveOil("LIDL", "2026-06-20", 529),
	oliveOil("LIDL", "2026-08-15", 579),
	oliveOil("LIDL", "2026-09-19", 579),
];

export const EXAMPLE_PRICES: PricesPage = buildPricesPage(
	rankPriceHistoryBySpend(buildPriceHistory(OLIVE_OIL_PURCHASES)),
	0,
);
