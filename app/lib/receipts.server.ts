import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { monthKeyOf } from "~/lib/date-range";
import type { MonthlySpendRow } from "~/lib/monthly-trend";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { normalizeProductName } from "~/lib/product-name";
import { toNetLine } from "~/lib/receipt-net-price";
import {
	canonicalizeSubcategory,
	FALLBACK_SUBCATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import type { StoreSpendInput } from "~/lib/store-chain";
import { normalizeStoreName } from "~/lib/store-name";
import { db, schema } from "../../db";

const {
	stores,
	categories,
	subcategories,
	productTypes,
	products,
	productAliases,
	receipts,
	receiptItems,
} = schema;

export async function getTotalsForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<{
	totalSpentCents: number;
	receiptCount: number;
	itemCount: number;
}> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const [[totalsRow], [itemsRow]] = await Promise.all([
		db
			.select({
				totalSpentCents: sql<number>`coalesce(sum(${receipts.totalPaidCents}), 0)`,
				receiptCount: sql<number>`count(*)`,
			})
			.from(receipts)
			.where(and(...conditions)),
		db
			.select({ itemCount: sql<number>`count(*)` })
			.from(receiptItems)
			.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
			.where(and(...conditions)),
	]);

	return {
		totalSpentCents: Number(totalsRow?.totalSpentCents ?? 0),
		receiptCount: Number(totalsRow?.receiptCount ?? 0),
		itemCount: Number(itemsRow?.itemCount ?? 0),
	};
}

export async function getTotalsForUser(userId: string): Promise<{
	totalSpentCents: number;
	receiptCount: number;
	itemCount: number;
}> {
	return getTotalsForUserInRange(userId);
}

/**
 * The earliest receipt on record for a user — the "All time" period tab's
 * lower bound, and the "First receipt {date} — N months" it reports.
 */
export async function getFirstReceiptDateForUser(
	userId: string,
): Promise<Date | null> {
	const [row] = await db
		.select({ transactionDate: receipts.transactionDate })
		.from(receipts)
		.where(eq(receipts.userId, userId))
		.orderBy(asc(receipts.transactionDate))
		.limit(1);

	return row?.transactionDate ?? null;
}

/**
 * Receipt spend bucketed by calendar month — the monthly-trend chart. Bucketing
 * happens in JS off the raw rows (not `strftime` in SQL) so the month frame is
 * the same local-time frame `monthKeysInRange` uses and the buckets reconcile
 * exactly with `getTotalsForUserInRange` over the same window. One user's
 * receipts in a bounded range is a small result set.
 *
 * Grouped by `transactionDate` — the purchase date printed on the receipt —
 * at month granularity only; roughly one receipt in seven carries the wrong
 * day, but the month is reliable.
 */
export async function getMonthlySpendForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<MonthlySpendRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const rows = await db
		.select({
			transactionDate: receipts.transactionDate,
			totalPaidCents: receipts.totalPaidCents,
		})
		.from(receipts)
		.where(and(...conditions));

	const byMonth = new Map<
		string,
		{ totalCents: number; receiptCount: number }
	>();
	for (const row of rows) {
		const key = monthKeyOf(row.transactionDate);
		const bucket = byMonth.get(key) ?? { totalCents: 0, receiptCount: 0 };
		bucket.totalCents += row.totalPaidCents;
		bucket.receiptCount += 1;
		byMonth.set(key, bucket);
	}

	return [...byMonth.entries()]
		.map(([monthKey, v]) => ({ monthKey, ...v }))
		.sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

/**
 * Receipt spend grouped by the store name the user confirmed at review — the
 * raw material for "Spend by chain" (`app/lib/store-chain.ts` folds the branch
 * strings onto chains). Sums `receipts.totalPaidCents`, the same column
 * `getTotalsForUserInRange` sums, so the chain rows reconcile exactly with
 * "Total spent".
 *
 * A `leftJoin` with a `coalesce`d name, not an inner join: the `storeId`
 * foreign key means every receipt has a store today, but the reconciliation is
 * load-bearing, so this keeps a receipt in the aggregate even if that ever
 * stops being true rather than letting it vanish silently. Grouped by
 * `stores.name`, not `stores.id`: two rows for one chain that differ only by
 * address (`findOrCreateStore` dedupes on the pair) fold here already.
 */
export async function getSpendingByStoreForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<StoreSpendInput[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const storeName = sql<string>`coalesce(${stores.name}, '(unknown store)')`;
	const rows = await db
		.select({
			storeName,
			totalCents: sql<number>`coalesce(sum(${receipts.totalPaidCents}), 0)`,
			receiptCount: sql<number>`count(*)`,
		})
		.from(receipts)
		.leftJoin(stores, eq(receipts.storeId, stores.id))
		.where(and(...conditions))
		.groupBy(storeName);

	return rows.map((row) => ({
		storeName: row.storeName,
		totalCents: Number(row.totalCents ?? 0),
		receiptCount: Number(row.receiptCount ?? 0),
	}));
}

export type SpendingByCategoryRow = {
	categoryId: string;
	categoryName: string;
	totalCents: number;
	/** Distinct subcategories with spend under this category — the drill-down
	 *  row's child count, so "N subcategories" needs no second query. */
	subcategoryCount: number;
};

export async function getSpendingsByCategoryForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<SpendingByCategoryRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const rows = await db
		.select({
			categoryId: categories.id,
			categoryName: categories.name,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			subcategoryCount: sql<number>`count(distinct ${subcategories.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.innerJoin(categories, eq(subcategories.categoryId, categories.id))
		.where(and(...conditions))
		.groupBy(categories.id, categories.name);

	return rows.map((row) => ({
		categoryId: row.categoryId,
		categoryName: row.categoryName,
		totalCents: Number(row.totalCents ?? 0),
		subcategoryCount: Number(row.subcategoryCount ?? 0),
	}));
}

/**
 * Restricts an aggregate to spend the grocery insights are about: a receipt
 * the user did not exclude at review, and a line that is food, drink or a
 * household consumable rather than the sweater bought alongside it.
 *
 * Both flags default to `true` in the schema, so nothing saved before
 * relevance existed is quietly dropped from a figure it used to be in.
 *
 * This is deliberately *not* applied to the spend breakdowns or to the totals
 * stat. Those answer "where did my money go", and a Categories tab that
 * silently omitted a restaurant meal would stop adding up to the Total spent
 * beside it. The Mirror and the opportunity cost are the two readings that
 * are *about* groceries, and those are the two that filter.
 */
function pantryOnlyConditions() {
	return [
		eq(receipts.pantryRelevant, true),
		eq(receiptItems.pantryRelevant, true),
	];
}

export type SpendingBySubcategoryRow = {
	categoryId: string;
	categoryName: string;
	subcategoryId: string;
	subcategoryName: string;
	totalCents: number;
	/** Distinct products with spend under this subcategory — the drill-down
	 *  row's child count. */
	productCount: number;
};

/**
 * `pantryOnly` is a parameter rather than a fixed rule because this one query
 * serves two readings with different questions. The Subcategories tab is a
 * spend breakdown and shows everything; the opportunity-cost stat asks what a
 * household spends on grocery treats, and a restaurant bill is not that.
 *
 * `categoryId` is the drill-down's parent filter — omitted, every subcategory
 * across every category comes back, which is what the opportunity-cost stat
 * and the (now unfiltered) Subcategories tab both still want.
 */
export async function getSpendingsBySubcategoryForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
	options: { categoryId?: string; pantryOnly?: boolean } = {},
): Promise<SpendingBySubcategoryRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));
	if (options.categoryId !== undefined)
		conditions.push(eq(subcategories.categoryId, options.categoryId));
	if (options.pantryOnly) conditions.push(...pantryOnlyConditions());

	const rows = await db
		.select({
			categoryId: categories.id,
			categoryName: categories.name,
			subcategoryId: subcategories.id,
			subcategoryName: subcategories.name,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			productCount: sql<number>`count(distinct ${products.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.innerJoin(categories, eq(subcategories.categoryId, categories.id))
		.where(and(...conditions))
		.groupBy(
			categories.id,
			categories.name,
			subcategories.id,
			subcategories.name,
		);

	return rows.map((row) => ({
		categoryId: row.categoryId,
		categoryName: row.categoryName,
		subcategoryId: row.subcategoryId,
		subcategoryName: row.subcategoryName,
		totalCents: Number(row.totalCents ?? 0),
		productCount: Number(row.productCount ?? 0),
	}));
}

/**
 * Distinct receipts contributing to a subcategory.
 *
 * This used to back a threshold that hid product-level detail below five
 * receipts. It no longer gates anything: the drill-down states the count as a
 * caveat instead ("From one receipt — what you bought that trip, not yet a
 * pattern"), which is the honest version of the same warning. The opportunity
 * card also uses it, for the "across N receipts" line.
 */
export async function getReceiptCountForSubcategoryInRange(
	userId: string,
	subcategoryId: string,
	from?: Date,
	to?: Date,
	options: { pantryOnly?: boolean } = {},
): Promise<number> {
	const conditions = [
		eq(receipts.userId, userId),
		eq(productTypes.subcategoryId, subcategoryId),
	];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));
	// The opportunity card's spend figure is `pantryOnly`; its receipt count
	// has to match, or a restaurant Alcohol receipt inflates the count next to
	// a figure it contributed nothing to.
	if (options.pantryOnly) conditions.push(...pantryOnlyConditions());

	const [row] = await db
		.select({ receiptCount: sql<number>`count(distinct ${receipts.id})` })
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.where(and(...conditions));

	return Number(row?.receiptCount ?? 0);
}

export type SubcategoryLabel = {
	id: string;
	name: string;
	categoryId: string;
};

/**
 * The display name and parent category for a subcategory, independent of any
 * spend in the current period — the drill-down breadcrumb's second segment
 * needs a label even when a period change has left that level's own query
 * empty.
 */
export async function getSubcategoryLabel(
	subcategoryId: string,
): Promise<SubcategoryLabel | undefined> {
	const [row] = await db
		.select({
			id: subcategories.id,
			name: subcategories.name,
			categoryId: subcategories.categoryId,
		})
		.from(subcategories)
		.where(eq(subcategories.id, subcategoryId))
		.limit(1);

	return row;
}

export type SpendingByProductRow = {
	id: string;
	name: string;
	purchaseCount: number;
	totalCents: number;
};

export async function getSpendingsByProductForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
	options: { subcategoryId?: string } = {},
): Promise<SpendingByProductRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));
	if (options.subcategoryId !== undefined)
		conditions.push(eq(productTypes.subcategoryId, options.subcategoryId));

	const rows = await db
		.select({
			id: products.id,
			name: products.rawName,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			purchaseCount: sql<number>`count(${receiptItems.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.where(and(...conditions))
		.groupBy(products.id, products.rawName);

	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		totalCents: Number(row.totalCents ?? 0),
		purchaseCount: Number(row.purchaseCount ?? 0),
	}));
}

export type ProductSpendWithinSubcategoryRow = {
	subcategoryId: string;
	subcategoryName: string;
	productId: string;
	productName: string;
	totalCents: number;
};

/**
 * Spend per product, carrying the subcategory each product sits under — the one
 * shape none of the breakdowns above produce, because the Mirror groups
 * products *within a parent* rather than ranking them globally. The join chain
 * is `getSpendingsBySubcategoryForUserInRange`'s, walked one level short: it
 * stops at `products` instead of collapsing them away, and does not join
 * `categories` since the Mirror groups by subcategory only.
 *
 * Unconditionally pantry-only, unlike the breakdown above: the Mirror is the
 * grocery-diversity reading and has no second caller wanting a whole-spend
 * version of it. "60% of your Fruits spend is bananas" is not improved by a
 * restaurant bill or a pair of socks being in the denominator.
 */
export async function getProductSpendWithinSubcategoryForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<ProductSpendWithinSubcategoryRow[]> {
	const conditions = [eq(receipts.userId, userId), ...pantryOnlyConditions()];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const rows = await db
		.select({
			subcategoryId: subcategories.id,
			subcategoryName: subcategories.name,
			productId: products.id,
			productName: products.rawName,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.where(and(...conditions))
		.groupBy(
			subcategories.id,
			subcategories.name,
			products.id,
			products.rawName,
		);

	return rows.map((row) => ({
		subcategoryId: row.subcategoryId,
		subcategoryName: row.subcategoryName,
		productId: row.productId,
		productName: row.productName,
		totalCents: Number(row.totalCents ?? 0),
	}));
}

/**
 * The raw material for "Groceries vs the rest" (`app/lib/relevance-buckets.ts`):
 * every receipt in the range with the two facts that decide its bucket
 * (`pantryRelevant`, `receiptKind`) and its paid total, plus line-item spend
 * grouped by the facts that split a *kept* receipt (`pantryRelevant`, category).
 *
 * Two queries rather than one join: the receipt list has to include receipts
 * with no stored line items — those still carry a total that must land in a
 * bucket — and an inner join would drop them. Bucketing itself is pure and
 * lives in `relevance-buckets.ts` so it can be tested without a database.
 *
 * Deliberately unfiltered: unlike the Mirror this reading is *about* the
 * non-grocery spend, so `pantryOnlyConditions()` would remove its whole point.
 */
export async function getRelevanceSplitInputsForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<{
	receipts: Array<{
		id: string;
		pantryRelevant: boolean;
		receiptKind: string | null;
		totalPaidCents: number;
	}>;
	lines: Array<{
		receiptId: string;
		pantryRelevant: boolean;
		categoryId: string;
		totalCents: number;
	}>;
}> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const [receiptRows, lineRows] = await Promise.all([
		db
			.select({
				id: receipts.id,
				pantryRelevant: receipts.pantryRelevant,
				receiptKind: receipts.receiptKind,
				totalPaidCents: receipts.totalPaidCents,
			})
			.from(receipts)
			.where(and(...conditions)),
		db
			.select({
				receiptId: receiptItems.receiptId,
				pantryRelevant: receiptItems.pantryRelevant,
				categoryId: subcategories.categoryId,
				totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			})
			.from(receiptItems)
			.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
			.innerJoin(products, eq(receiptItems.productId, products.id))
			.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
			.innerJoin(
				subcategories,
				eq(productTypes.subcategoryId, subcategories.id),
			)
			.where(and(...conditions))
			.groupBy(
				receiptItems.receiptId,
				receiptItems.pantryRelevant,
				subcategories.categoryId,
			),
	]);

	return {
		receipts: receiptRows.map((row) => ({
			id: row.id,
			pantryRelevant: row.pantryRelevant,
			receiptKind: row.receiptKind,
			totalPaidCents: Number(row.totalPaidCents ?? 0),
		})),
		lines: lineRows.map((row) => ({
			receiptId: row.receiptId,
			pantryRelevant: row.pantryRelevant,
			categoryId: row.categoryId,
			totalCents: Number(row.totalCents ?? 0),
		})),
	};
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findOrCreateStore(
	tx: Tx,
	store: ExtractedReceipt["store"],
): Promise<string> {
	const name = store.name.trim();
	const { address } = store;

	// Match the name case- and accent-insensitively (see `normalizeStoreName`):
	// a receipt header is printed in all caps and the model title-cases it
	// inconsistently between scans, so "MERCADONA" / "Mercadona" and "MINIPREÇO"
	// / "Minipreço" must each resolve to one store row — two rows for one shop
	// split the dashboard's spend-by-store and defeat
	// `findPossibleDuplicateReceipt`. The address, when the model read one, still
	// has to match exactly. Filtered in JS rather than SQL because SQLite's
	// `lower()` cannot fold "Ç"; the candidate set is one address's rows, or the
	// addressless ones, which stays small at this app's volume.
	//
	// An empty key (a name that is all punctuation — the schema admits a blank
	// one) matches nothing: better a stray extra row than every blank-named
	// receipt folded together. `stores` has no ordering column, so when a shop
	// already has two rows that normalise equal — only possible from data
	// written before this check existed — which spelling wins is down to SQLite's
	// row order; a one-off merge is the fix for those, not this lookup. There is
	// still no unique constraint on the name, so two concurrent transactions can
	// both miss and both insert; harmless at single-user volume and no worse than
	// before, just a slightly wider SELECT→INSERT window.
	const key = normalizeStoreName(name);
	const candidates = await tx
		.select()
		.from(stores)
		.where(
			address === null ? isNull(stores.address) : eq(stores.address, address),
		);
	const existing = key
		? candidates.find((row) => normalizeStoreName(row.name) === key)
		: undefined;

	if (existing) {
		return existing.id;
	}

	const [inserted] = await tx
		.insert(stores)
		.values({
			id: randomUUID(),
			name,
			address,
		})
		.returning();

	return inserted.id;
}

async function findOrCreateCategory(
	tx: Tx,
	categoryId: string,
): Promise<string> {
	const existing = await tx
		.select()
		.from(categories)
		.where(eq(categories.id, categoryId))
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const [inserted] = await tx
		.insert(categories)
		.values({
			id: categoryId,
			name: categoryId,
		})
		.returning();

	return inserted.id;
}

/**
 * The subcategory row for a name, created on first sighting.
 *
 * Looked up **by id**, which `subcategoryKey` derives from the name, rather
 * than by the name itself. The two are not interchangeable: a lookup by
 * display name missed a stored `Produce` when the model returned `produce`,
 * and then tried to insert the id that stored row already held — a primary-key
 * violation surfacing as a 500 at save time. Keying the read the same way the
 * write is keyed makes the collision a *hit* instead, which is the whole of
 * "`produce` and `Produce` can no longer coexist".
 *
 * The first spelling to arrive supplies the stored display name; later ones
 * resolve onto it. `canonicalizeSubcategory` runs before this, so a name in
 * the canonical vocabulary has already been rewritten to the vocabulary's own
 * spelling and cannot be the arbitrary one.
 */
async function findOrCreateSubcategory(
	tx: Tx,
	categoryId: string,
	name: string,
): Promise<string> {
	const id = `${categoryId}:${subcategoryKey(name)}`;

	const existing = await tx
		.select()
		.from(subcategories)
		.where(eq(subcategories.id, id))
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const [inserted] = await tx
		.insert(subcategories)
		.values({
			id,
			name,
			categoryId,
		})
		.returning();

	return inserted.id;
}

/**
 * The product-type row for a name, created on first sighting. Keyed by id for
 * exactly the reason `findOrCreateSubcategory` is — `"Milk"` against a stored
 * `"milk"` was the same 500 — and with the same first-spelling-wins rule for
 * the stored display name.
 *
 * Product types have no canonical vocabulary of their own: they are the level
 * the model is meant to invent at ("Whole Milk", "White Bread"). Keying them
 * still collapses the spellings that carry no identity.
 */
async function findOrCreateProductType(
	tx: Tx,
	subcategoryId: string,
	name: string,
): Promise<string> {
	const id = `${subcategoryId}:${subcategoryKey(name)}`;

	const existing = await tx
		.select()
		.from(productTypes)
		.where(eq(productTypes.id, id))
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const [inserted] = await tx
		.insert(productTypes)
		.values({
			id,
			name,
			subcategoryId,
		})
		.returning();

	return inserted.id;
}

async function findOrCreateProduct(
	tx: Tx,
	productTypeId: string,
	rawName: string,
): Promise<{ id: string; created: boolean }> {
	const existing = await tx
		.select()
		.from(products)
		.where(
			and(
				eq(products.rawName, rawName),
				eq(products.productTypeId, productTypeId),
			),
		)
		.limit(1);

	if (existing.length > 0) return { id: existing[0].id, created: false };

	const [inserted] = await tx
		.insert(products)
		.values({
			id: randomUUID(),
			rawName,
			productTypeId,
		})
		.returning();

	return { id: inserted.id, created: true };
}

/**
 * Layer 1: the alias already learned for this normalised name, if any.
 *
 * The store-scoped row wins over the global one — see the table's own comment
 * for why both exist.
 */
async function findAliasedProduct(
	tx: Tx,
	normalizedName: string,
	storeId: string,
): Promise<string | null> {
	const matches = await tx
		.select({
			productId: productAliases.productId,
			storeId: productAliases.storeId,
		})
		.from(productAliases)
		.where(
			and(
				eq(productAliases.normalizedName, normalizedName),
				or(eq(productAliases.storeId, storeId), isNull(productAliases.storeId)),
			),
		);

	const scoped = matches.find((row) => row.storeId !== null);
	return (scoped ?? matches[0])?.productId ?? null;
}

/**
 * The product a receipt line names, resolving through the alias table and
 * teaching it the answer when it does not already know.
 *
 * Layer 0 (`normalizeProductName`) collapses the spellings of a name that
 * cannot carry identity; layer 1 looks the result up. **On a hit, the line's
 * freshly extracted classification is deliberately discarded** — the alias's
 * product, and therefore its product type, wins. That is the point of the
 * table: without it, the same string classified `Fruits` today and `Produce`
 * tomorrow becomes two products and every insight double-counts it. The
 * taxonomy find-or-creates are skipped entirely on a hit rather than being run
 * and thrown away, so a hit writes nothing but the receipt item.
 *
 * On a miss the taxonomy is walked as before and the resolution is written
 * back, globally — so the *next* sighting of that spelling, at any store, is a
 * single indexed lookup.
 */
async function resolveProduct(
	tx: Tx,
	item: ExtractedReceipt["receipt"]["items"][number],
	storeId: string,
): Promise<string> {
	// An empty key would collapse every unnameable line onto one product, so
	// those lines skip the cascade and fall back to the pre-alias behaviour.
	const normalizedName = normalizeProductName(item.rawName);

	if (normalizedName !== "") {
		const aliased = await findAliasedProduct(tx, normalizedName, storeId);
		if (aliased !== null) return aliased;
	}

	const categoryId = await findOrCreateCategory(tx, item.category);

	// The write boundary is where canonicalisation has to happen, not merely
	// where it usually already has. Pass 2 canonicalises its own output and the
	// review select offers canonical names, but a draft is stored as JSON and
	// replayed later, so the last thing before the row is written re-resolves
	// the name rather than trusting it. An off-vocabulary name survives as
	// itself — it was a deliberate proposal by the time it got here.
	const subcategory = canonicalizeSubcategory(
		item.category,
		item.subcategory,
	) ?? { name: FALLBACK_SUBCATEGORY, canonical: true };
	const subcategoryId = await findOrCreateSubcategory(
		tx,
		categoryId,
		subcategory.name,
	);
	const productTypeId = await findOrCreateProductType(
		tx,
		subcategoryId,
		item.productType,
	);
	const product = await findOrCreateProduct(tx, productTypeId, item.rawName);

	if (normalizedName === "") return product.id;

	// `onConflictDoNothing` rather than a plain insert: two confirms racing on
	// the same new name both miss the lookup above, and the loser must resolve
	// to whatever the winner wrote instead of failing the whole receipt.
	const [alias] = await tx
		.insert(productAliases)
		.values({
			id: randomUUID(),
			normalizedName,
			storeId: null,
			productId: product.id,
		})
		.onConflictDoNothing()
		.returning();

	if (alias !== undefined) return product.id;

	const winner = await findAliasedProduct(tx, normalizedName, storeId);
	if (winner === null || winner === product.id) return product.id;

	// The line now points at the winner's product, so a row this call created
	// a moment ago would be left with no items and no alias reaching it.
	if (product.created) {
		await tx.delete(products).where(eq(products.id, product.id));
	}

	return winner;
}

/**
 * Whether a saved receipt was extracted from the file at `publicId`.
 *
 * The upload pre-flight needs this to tell a genuine duplicate from an
 * orphan. A Cloudinary blob used to exist only because the server had just
 * written it, so existence alone meant "already scanned"; now the browser
 * writes it, and a closed tab leaves a blob that nothing references. Only a
 * blob a saved receipt or a live review points at is a reason to refuse.
 *
 * Receipts confirmed before `source_public_id` existed have none, so their
 * files look like orphans and could be scanned a second time. That is the
 * pre-existing shape of the column (it is nullable for exactly that reason)
 * and affects only receipts saved before it was added.
 */
/**
 * Every subcategory name already stored, grouped by category.
 *
 * Feeds the review screen's select, which offers the canonical vocabulary
 * *plus* whatever has been learned — so a proposal a user accepted once is
 * offered like any other name afterwards instead of being re-flagged as a
 * proposal on every future receipt.
 *
 * Not scoped by `userId`, and deliberately so: `subcategories` is a global
 * taxonomy table with no user column, alongside `stores`, `categories` and
 * `products` — a subcategory is a property of the retail world, not of a
 * household. It carries no personal data; the user-scoped tables are
 * `receipts` and `receipt_items`, which this does not touch.
 */
export async function listSubcategoryNamesByCategory(): Promise<
	Record<string, string[]>
> {
	const rows = await db
		.select({
			categoryId: subcategories.categoryId,
			name: subcategories.name,
		})
		.from(subcategories);

	const byCategory: Record<string, string[]> = {};
	for (const row of rows) {
		const names = byCategory[row.categoryId] ?? [];
		names.push(row.name);
		byCategory[row.categoryId] = names;
	}
	return byCategory;
}

/**
 * Looks up the saved receipt a duplicate upload's bytes already produced, with
 * enough to show the user which one it was — not just that one exists.
 *
 * `store` is typed non-optional because `receipts.storeId` is `NOT NULL`
 * (`db/schema.ts`) and every store row is inserted before the receipt that
 * references it — not something Drizzle's relational query API enforces at
 * the type level for a `one()` relation, so a schema change here needs a
 * second look at this assumption.
 */
export async function findReceiptBySourcePublicId(
	userId: string,
	publicId: string,
): Promise<
	| {
			id: string;
			transactionDate: Date;
			totalPaidCents: number;
			currency: string;
			store: { name: string };
	  }
	| undefined
> {
	return db.query.receipts.findFirst({
		columns: {
			id: true,
			transactionDate: true,
			totalPaidCents: true,
			currency: true,
		},
		with: { store: { columns: { name: true } } },
		where: and(
			eq(receipts.userId, userId),
			eq(receipts.sourcePublicId, publicId),
		),
	});
}

/**
 * How far the transaction date on the receipt under review may sit from a saved
 * receipt's and still count as "the same day, read twice".
 *
 * The model reads the date at month granularity and gets the day wrong on
 * roughly one receipt in seven (see the note on `getMonthlySpendForUserInRange`),
 * so an exact-day match would let the same receipt, scanned again, fail to
 * recognise itself. Three days each way absorbs that; it is still narrow enough
 * that a genuine second trip to the same shop for the exact same amount is
 * unlikely to land inside it — and if it does, the warning is only advisory.
 */
const DUPLICATE_DATE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export type PossibleDuplicateReceipt = {
	id: string;
	store: string;
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
};

/**
 * A saved receipt that looks like the same purchase as the one being reviewed —
 * same shop, same amount, same currency, within a few days — whatever the two
 * source files looked like.
 *
 * This is the match the byte-hash check (`findReceiptBySourcePublicId`) cannot
 * make: a receipt re-photographed, re-cropped, or re-encoded (HEIC vs JPEG) has
 * different bytes and a different `sourcePublicId` but the same store, date and
 * total. Matched on the store name, not `storeId`, so two address variants of
 * one shop fold together (as `getSpendingByStoreForUserInRange` does by grouping
 * on the name). The name is folded for case and accents here;
 * `getSpendingByStoreForUserInRange` still groups on the raw column, so a pair
 * of `stores` rows differing only in case — possible only from data written
 * before this check existed — stays split in that view until it is merged.
 *
 * Advisory only: the review screen shows the hit as a dismissable warning and
 * the user decides. Newest first, first match wins — one example is all the
 * caller needs.
 *
 * Deliberately narrow, since a false positive costs the user a needless
 * dismissal: the store name must match once case, accents and surrounding
 * whitespace are folded (`normalizeStoreName`) — so a re-scan the model
 * title-cases or de-accents differently still recognises itself, while
 * chain-name drift like a branch suffix still misses — and the total to the
 * cent. The date is the one fuzzy field — see `DUPLICATE_DATE_WINDOW_MS`. A date
 * the model read at month granularity collapses to the 1st, which both over- and
 * under-matches within that window; not worth special-casing for an advisory
 * check.
 */
export async function findPossibleDuplicateReceipt(
	userId: string,
	criteria: {
		storeName: string;
		transactionDate: Date;
		totalPaidCents: number;
		currency: string;
	},
): Promise<PossibleDuplicateReceipt | undefined> {
	// A model can misread the date into something `new Date()` cannot parse at
	// all — month 26, say (`review-date-plausibility.ts` has the full picture).
	// The window maths below would then bind `NaN` into the query and libsql
	// rejects that, 500-ing the review screen before the user can even fix the
	// field. There is nothing to match a duplicate against without a usable
	// date, and this check is advisory anyway, so bail.
	if (Number.isNaN(criteria.transactionDate.getTime())) {
		return undefined;
	}

	const earliest = new Date(
		criteria.transactionDate.getTime() - DUPLICATE_DATE_WINDOW_MS,
	);
	const latest = new Date(
		criteria.transactionDate.getTime() + DUPLICATE_DATE_WINDOW_MS,
	);

	const rows = await db
		.select({
			id: receipts.id,
			store: stores.name,
			transactionDate: receipts.transactionDate,
			totalPaidCents: receipts.totalPaidCents,
			currency: receipts.currency,
		})
		.from(receipts)
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(
			and(
				eq(receipts.userId, userId),
				gte(receipts.transactionDate, earliest),
				lte(receipts.transactionDate, latest),
				eq(receipts.totalPaidCents, criteria.totalPaidCents),
				eq(receipts.currency, criteria.currency),
			),
		)
		.orderBy(desc(receipts.transactionDate));

	// The store name is folded for case and accents (`normalizeStoreName`),
	// which SQLite cannot do in the query, so that predicate is applied here.
	// The rest — an exact total, an exact currency, a few days of date — is
	// selective enough that `rows` is a handful at most in all but pathological
	// cases (a shop visited for the identical amount several times in a week).
	// An empty key (an all-punctuation name) has nothing to match on, so it
	// never raises the advisory.
	const key = normalizeStoreName(criteria.storeName);
	if (!key) return undefined;
	return rows.find((row) => normalizeStoreName(row.store) === key);
}

/** Where a confirmed receipt's source file lives, for `persistExtractedReceipts`. */
export type ReceiptSource = {
	/** Cloudinary `public_id` of the already-uploaded source file. */
	publicId: string;
	filename: string;
	contentType: string;
};

export async function persistExtractedReceipts(
	extracted: { data: ExtractedReceipt; source: ReceiptSource }[],
	userId: string,
): Promise<void> {
	for (const { data: receiptData, source } of extracted) {
		await db.transaction(async (tx) => {
			const storeId = await findOrCreateStore(tx, receiptData.store);

			// The review action already turns away a payload whose date won't
			// parse, but this is the persistence boundary: an unparseable date
			// binds NaN into the insert and corrupts the row's `transaction_date`
			// (or fails the write), so enforce it here too regardless of caller.
			const transactionDate = new Date(receiptData.receipt.transactionDate);
			if (Number.isNaN(transactionDate.getTime())) {
				throw new Error(
					`Cannot persist receipt: unparseable transaction date ${JSON.stringify(
						receiptData.receipt.transactionDate,
					)}`,
				);
			}

			const [receiptRow] = await tx
				.insert(receipts)
				.values({
					id: randomUUID(),
					userId,
					storeId,
					transactionDate,
					totalPaidCents: receiptData.receipt.totalPaidCents,
					currency: receiptData.receipt.currency,
					receiptKind: receiptData.receipt.receiptKind ?? null,
					// The review payload is client JSON, so the flags are read
					// defensively here as well as when the draft is built: only
					// an explicit `false` excludes a receipt or a line, and an
					// older draft that carries neither field keeps counting.
					pantryRelevant: receiptData.receipt.pantryRelevant !== false,
					sourcePublicId: source.publicId,
					sourceFilename: source.filename,
					sourceContentType: source.contentType,
				})
				.returning();

			for (const item of receiptData.receipt.items) {
				const productId = await resolveProduct(tx, item, storeId);

				// The persistence boundary: the receipt's gross price and
				// discount are reduced to the net pair these columns hold, and
				// go no further.
				const net = toNetLine(item);

				await tx.insert(receiptItems).values({
					id: randomUUID(),
					receiptId: receiptRow.id,
					productId,
					quantity: net.quantity,
					unitPriceCents: net.unitPriceCents,
					totalPriceCents: net.totalPriceCents,
					pantryRelevant: item.pantryRelevant !== false,
				});
			}
		});
	}
}
