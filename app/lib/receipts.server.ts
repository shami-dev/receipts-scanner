import { randomUUID } from "node:crypto";
import {
	and,
	asc,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	or,
	sql,
} from "drizzle-orm";
import { deleteReceiptFile } from "~/lib/cloudinary.server";
import { monthKeyOf } from "~/lib/date-range";
import type { ExtractedReceipt } from "~/lib/openai.server";
import type { MonthlySpendRow } from "~/lib/period-comparison";
import type { PriceHistoryPurchase } from "~/lib/price-history";
import { normalizeProductName } from "~/lib/product-name";
import { toNetLine } from "~/lib/receipt-net-price";
import {
	canonicalizeSubcategory,
	FALLBACK_SUBCATEGORY,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import { checkTransactionYear } from "~/lib/review-date-plausibility";
import type { StoreSpendInput } from "~/lib/store-chain";
import { canonicalStoreName, normalizeStoreName } from "~/lib/store-name";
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

export interface ReceiptListFilter {
	from?: Date;
	to?: Date;
	/** Store ids already resolved from a `?chain=` or `?store=` filter — see `storeIdsForUser`. An empty array matches no receipts, distinct from `undefined`'s "no store filter". */
	storeIds?: string[];
	/** Restricts to receipts holding at least one line of this product type — the dashboard's "By subcategory" drill-down link. */
	productTypeId?: string;
}

/**
 * The store ids a `?chain=`/`?store=` filter resolves to, for `ReceiptListFilter.storeIds`.
 *
 * Resolved against the stores this user has actually bought from, not the
 * whole `stores` table: a user's distinct stores are a small set, so folding
 * `predicate` over that set in JS is cheap and lets the caller use
 * `chainOf`/`normalizeStoreName` — neither of which SQLite can compute — same
 * as `findOrCreateStore` and `findPossibleDuplicateReceipt` already do.
 */
export async function storeIdsForUser(
	userId: string,
	predicate: (storeName: string) => boolean,
): Promise<string[]> {
	const rows = await db
		.selectDistinct({ id: stores.id, name: stores.name })
		.from(receipts)
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(eq(receipts.userId, userId));
	return rows.filter((row) => predicate(row.name)).map((row) => row.id);
}

/** Conditions shared by `listReceiptsForUser` and `getReceiptMonthSubtotalsForUser` — the two must agree on what "this filter" means, or the list and its own month subtotals would disagree. */
function receiptListConditions(userId: string, filter: ReceiptListFilter) {
	const conditions = [eq(receipts.userId, userId)];
	if (filter.from !== undefined)
		conditions.push(gte(receipts.transactionDate, filter.from));
	if (filter.to !== undefined)
		conditions.push(lte(receipts.transactionDate, filter.to));
	if (filter.storeIds !== undefined) {
		// `inArray` already resolves an empty array to `sql`false``, so a filter
		// that matched no stores correctly returns no rows rather than every row.
		conditions.push(inArray(receipts.storeId, filter.storeIds));
	}
	if (filter.productTypeId !== undefined) {
		conditions.push(sql`exists (
			select 1 from ${receiptItems}
			inner join ${products} on ${products.id} = ${receiptItems.productId}
			where ${receiptItems.receiptId} = ${receipts.id}
			and ${products.productTypeId} = ${filter.productTypeId}
		)`);
	}
	return conditions;
}

/** One receipt line matching a `productTypeId` filter — the printed wording a
 *  misread looks like, not the resolved product-type name the filter itself
 *  ranks by. */
export type ReceiptListMatchedLine = {
	rawName: string;
	quantity: number;
	totalPriceCents: number;
};

export type ReceiptListRow = {
	id: string;
	storeName: string;
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	sourcePublicId: string | null;
	sourceContentType: string | null;
	/** Only populated when the filter carries a `productTypeId` — the lines on
	 *  this receipt that matched it. */
	matchedLines?: ReceiptListMatchedLine[];
};

export type ReceiptListPage = {
	rows: ReceiptListRow[];
	/** Opaque — pass back as `cursor` for the next page. `null` past the last one. */
	nextCursor: string | null;
};

const RECEIPTS_PAGE_SIZE = 30;

function encodeReceiptCursor(date: Date, id: string): string {
	return `${date.getTime()}:${id}`;
}

function decodeReceiptCursor(
	cursor: string,
): { date: Date; id: string } | null {
	const [rawTime, id] = cursor.split(":");
	const time = Number(rawTime);
	if (!id || Number.isNaN(time)) return null;
	return { date: new Date(time), id };
}

/**
 * A page of a user's saved receipts, newest first — the `/receipts` list.
 *
 * Ordered by `(transactionDate, id)` both descending, so same-day receipts
 * still have a stable order to paginate over; the cursor is that pair from the
 * last row of the previous page, not an offset, so a receipt saved or deleted
 * between two page loads can't shift the rest of the list. Served by
 * `receipts_user_id_transaction_date_idx`.
 */
export async function listReceiptsForUser(
	userId: string,
	filter: ReceiptListFilter & { cursor?: string; limit?: number } = {},
): Promise<ReceiptListPage> {
	const limit = filter.limit ?? RECEIPTS_PAGE_SIZE;
	const conditions = receiptListConditions(userId, filter);

	if (filter.cursor) {
		const decoded = decodeReceiptCursor(filter.cursor);
		if (decoded) {
			const cursorCondition = or(
				lt(receipts.transactionDate, decoded.date),
				and(
					eq(receipts.transactionDate, decoded.date),
					lt(receipts.id, decoded.id),
				),
			);
			if (cursorCondition) conditions.push(cursorCondition);
		}
	}

	const rows = await db
		.select({
			id: receipts.id,
			storeName: sql<string>`coalesce(${stores.name}, '(unknown store)')`,
			transactionDate: receipts.transactionDate,
			totalPaidCents: receipts.totalPaidCents,
			currency: receipts.currency,
			sourcePublicId: receipts.sourcePublicId,
			sourceContentType: receipts.sourceContentType,
			itemCount: sql<number>`(
				select count(*) from ${receiptItems}
				where ${receiptItems.receiptId} = ${receipts.id}
			)`,
		})
		.from(receipts)
		.leftJoin(stores, eq(receipts.storeId, stores.id))
		.where(and(...conditions))
		.orderBy(desc(receipts.transactionDate), desc(receipts.id))
		.limit(limit + 1);

	const hasMore = rows.length > limit;
	const page = hasMore ? rows.slice(0, limit) : rows;
	const last = page.at(-1);
	const nextCursor =
		hasMore && last ? encodeReceiptCursor(last.transactionDate, last.id) : null;

	const matchesByReceipt = await matchedLinesByReceipt(
		page.map((row) => row.id),
		filter.productTypeId,
	);

	return {
		rows: page.map((row) => ({
			...row,
			itemCount: Number(row.itemCount),
			matchedLines: matchesByReceipt?.get(row.id) ?? undefined,
		})),
		nextCursor,
	};
}

/**
 * The printed lines behind a `productTypeId` filter, one page's worth of
 * receipts at a time — the "why is milk so high" view: each matched receipt
 * shows the exact wording it was bought under, not the product-type name the
 * filter itself ranks by. `undefined` (not an empty map) when there is no
 * filter at all, so the caller can tell "no filter" from "filtered, no
 * matches on this page" — the latter can't happen since every row here came
 * from a query already scoped to receipts holding at least one match.
 */
async function matchedLinesByReceipt(
	receiptIds: string[],
	productTypeId: string | undefined,
): Promise<Map<string, ReceiptListMatchedLine[]> | undefined> {
	if (productTypeId === undefined) return undefined;
	const byReceipt = new Map<string, ReceiptListMatchedLine[]>();
	if (receiptIds.length === 0) return byReceipt;

	const rows = await db
		.select({
			receiptId: receiptItems.receiptId,
			rawName: products.rawName,
			quantity: receiptItems.quantity,
			totalPriceCents: receiptItems.totalPriceCents,
		})
		.from(receiptItems)
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.where(
			and(
				eq(products.productTypeId, productTypeId),
				inArray(receiptItems.receiptId, receiptIds),
			),
		)
		// Unqualified `rowid` is ambiguous once `products` is joined in — unlike
		// `getReceiptForUser`'s single-table use of the same trick.
		.orderBy(sql`${receiptItems}.rowid`);

	for (const row of rows) {
		const lines = byReceipt.get(row.receiptId) ?? [];
		lines.push({
			rawName: row.rawName,
			quantity: row.quantity,
			totalPriceCents: row.totalPriceCents,
		});
		byReceipt.set(row.receiptId, lines);
	}
	return byReceipt;
}

/**
 * The total lines and receipts a `productTypeId` filter matches across the
 * *whole* filtered set, not just one page — the `/receipts` header's "N lines
 * on M receipts" once a product-type drill-down is active. Mirrors
 * `getReceiptMonthSubtotalsForUser`'s "whole set, not the page" shape.
 */
export async function getProductTypeMatchTotals(
	userId: string,
	filter: ReceiptListFilter & { productTypeId: string },
): Promise<{ lineCount: number; receiptCount: number }> {
	const conditions = receiptListConditions(userId, filter);
	const [row] = await db
		.select({
			lineCount: sql<number>`count(*)`,
			receiptCount: sql<number>`count(distinct ${receipts.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.leftJoin(stores, eq(receipts.storeId, stores.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.where(
			and(...conditions, eq(products.productTypeId, filter.productTypeId)),
		);

	return {
		lineCount: Number(row?.lineCount ?? 0),
		receiptCount: Number(row?.receiptCount ?? 0),
	};
}

/**
 * The display name of a product type, for the `/receipts` filter chip — or
 * `null` for an id that doesn't exist (a stale or hand-edited `?productType=`),
 * which the route reads as "ignore this filter" rather than a 404: product
 * types are global and carry no personal data, so there's nothing to protect
 * by refusing the lookup, only a broken link to fail softly on.
 */
export async function getProductTypeName(id: string): Promise<string | null> {
	const [row] = await db
		.select({ name: productTypes.name })
		.from(productTypes)
		.where(eq(productTypes.id, id))
		.limit(1);
	return row?.name ?? null;
}

export type ReceiptMonthSubtotal = {
	/** `YYYY-MM`, see `monthKeyOf`. */
	monthKey: string;
	receiptCount: number;
	totalCents: number;
};

/**
 * Every month a filter's receipts fall in, with its own count and total — the
 * `/receipts` list's month-group headers. Computed over the *whole* filtered
 * set, not just one page, so a header reads right even before "Load more" has
 * pulled that month's later receipts in.
 *
 * Bucketed in JS like `getMonthlySpendForUserInRange`, for the same reason: one
 * user's receipts in a bounded range is a small result set, and the month frame
 * has to be the local-time frame every other date helper here uses.
 */
export async function getReceiptMonthSubtotalsForUser(
	userId: string,
	filter: ReceiptListFilter = {},
): Promise<ReceiptMonthSubtotal[]> {
	const conditions = receiptListConditions(userId, filter);

	const rows = await db
		.select({
			transactionDate: receipts.transactionDate,
			totalPaidCents: receipts.totalPaidCents,
		})
		.from(receipts)
		.leftJoin(stores, eq(receipts.storeId, stores.id))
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
		.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

export type ReceiptDetailItem = {
	id: string;
	rawName: string;
	categoryId: string;
	subcategoryName: string;
	productTypeName: string;
	quantity: number;
	unitPriceCents: number;
	totalPriceCents: number;
	pantryRelevant: boolean;
	/** Null on a line saved before this breakdown was stored. */
	grossPriceCents: number | null;
	discountCents: number | null;
	taxClass: string | null;
	taxRatePercent: number | null;
	originalUnitPriceCents: number | null;
	loyaltyDiscountCents: number | null;
	discountPercent: number | null;
	/** Null on a line saved before this column existed. */
	unit: "pieces" | "kg" | null;
	/** The receipt's own printed amount; null there too if it printed none. */
	quantityPrinted: number | null;
};

export type ReceiptDetail = {
	id: string;
	storeName: string;
	storeAddress: string | null;
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	sourcePublicId: string | null;
	sourceFilename: string | null;
	sourceContentType: string | null;
	items: ReceiptDetailItem[];
};

/**
 * One saved receipt with its lines — the `/receipts/:id` view, and the seed of
 * its edit form (`savedReceiptToExtraction`). `undefined` covers both "no such
 * receipt" and "not this user's", which the route turns into the same 404
 * either way.
 *
 * Lines come back in insertion order (`rowid`): `receipt_items` has no
 * position column, but it is written in the receipt's own order, so this is
 * the order the paper printed them in.
 */
export async function getReceiptForUser(
	userId: string,
	id: string,
): Promise<ReceiptDetail | undefined> {
	const row = await db.query.receipts.findFirst({
		where: and(eq(receipts.id, id), eq(receipts.userId, userId)),
		with: {
			store: { columns: { name: true, address: true } },
			items: {
				orderBy: sql`rowid`,
				with: {
					product: {
						columns: { rawName: true },
						with: { productType: { with: { subcategory: true } } },
					},
				},
			},
		},
	});
	if (!row) return undefined;

	return {
		id: row.id,
		storeName: row.store.name,
		storeAddress: row.store.address,
		transactionDate: row.transactionDate,
		totalPaidCents: row.totalPaidCents,
		currency: row.currency,
		sourcePublicId: row.sourcePublicId,
		sourceFilename: row.sourceFilename,
		sourceContentType: row.sourceContentType,
		items: row.items.map((item) => ({
			id: item.id,
			rawName: item.product.rawName,
			categoryId: item.product.productType.subcategory.categoryId,
			subcategoryName: item.product.productType.subcategory.name,
			productTypeName: item.product.productType.name,
			quantity: item.quantity,
			unitPriceCents: item.unitPriceCents,
			totalPriceCents: item.totalPriceCents,
			pantryRelevant: item.pantryRelevant,
			grossPriceCents: item.grossPriceCents,
			discountCents: item.discountCents,
			taxClass: item.taxClass,
			taxRatePercent: item.taxRatePercent,
			originalUnitPriceCents: item.originalUnitPriceCents,
			loyaltyDiscountCents: item.loyaltyDiscountCents,
			discountPercent: item.discountPercent,
			unit: item.unit,
			quantityPrinted: item.quantityPrinted,
		})),
	};
}

/**
 * Deletes a saved receipt and its lines in one userId-scoped transaction, then
 * the Cloudinary blob it was extracted from — best-effort and outside the
 * transaction, the same order `discardPendingReceipt` uses, since a surviving
 * blob only costs storage while a failed delete must not leave the DB row
 * behind.
 *
 * Returns whether a matching receipt existed at all, so the route can 404 a
 * missing or someone-else's id instead of reporting success either way.
 */
export async function deleteReceiptForUser(
	userId: string,
	id: string,
): Promise<boolean> {
	const deleted = await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ sourcePublicId: receipts.sourcePublicId })
			.from(receipts)
			.where(and(eq(receipts.id, id), eq(receipts.userId, userId)))
			.limit(1);
		if (!row) return null;

		await tx.delete(receiptItems).where(eq(receiptItems.receiptId, id));
		await tx.delete(receipts).where(eq(receipts.id, id));
		return row;
	});

	if (!deleted) return false;

	if (deleted.sourcePublicId) {
		try {
			await deleteReceiptFile(deleted.sourcePublicId);
		} catch {
			// Best-effort, as `deleteBlobBestEffort` is elsewhere: the row is
			// already gone, and a surviving blob only costs storage.
		}
	}

	return true;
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
 * Receipt spend and trips grouped by the store name the user confirmed at
 * review — the raw material for "By store"
 * (`app/lib/store-chain.ts` folds the branch strings onto chains). Sums
 * `receipts.totalPaidCents`, the same column `getTotalsForUserInRange` sums, so
 * the store rows reconcile exactly with the period's total spend.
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
	/** Distinct subcategories with spend under this category, so a row that
	 *  wants to say "N subcategories" needs no second query. */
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
 * Restricts an aggregate to food and drink: a line the user did not flag as
 * non-food at review (see `non-food-cue.tsx`). This app tracks food only, so a
 * kept non-food line stays in the receipt total but is left out of the figures
 * that are *about* what a household eats.
 *
 * The flag defaults to `true` in the schema, so nothing saved before it
 * existed is quietly dropped from a figure it used to be in.
 *
 * This is deliberately *not* applied to the spend breakdowns or to the totals
 * stat. Those answer "where did my money go", and a Categories tab that
 * silently omitted a kept non-food line would stop adding up to the Total spent
 * beside it.
 */
function pantryOnlyConditions() {
	return [eq(receiptItems.pantryRelevant, true)];
}

export type SpendingBySubcategoryRow = {
	categoryId: string;
	categoryName: string;
	subcategoryId: string;
	subcategoryName: string;
	totalCents: number;
	/** Distinct products with spend under this subcategory. */
	productCount: number;
};

/**
 * `pantryOnly` is a parameter rather than a fixed rule because this one query
 * serves two readings with different questions. A spend breakdown shows
 * everything and has to keep adding up to the period total; a food-only
 * reading asks what a household spends on food, and a non-food line is not
 * that.
 *
 * `categoryId` scopes the rows to one parent category. Omitted — which is how
 * the breakdown reads it — every subcategory across every category comes back.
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

	// One row per product type ("Bananas"), not per `products` row: a product is
	// the receipt's printed wording, so "BANANA" at one shop and "Banana kg" at
	// another are two products but one thing bought. `products` stays joined
	// only as the bridge from the line to its type.
	const rows = await db
		.select({
			id: productTypes.id,
			name: productTypes.name,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			purchaseCount: sql<number>`count(${receiptItems.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.where(and(...conditions))
		.groupBy(productTypes.id, productTypes.name);

	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		totalCents: Number(row.totalCents ?? 0),
		purchaseCount: Number(row.purchaseCount ?? 0),
	}));
}

export type SpendingByProductInSubcategoryRow = SpendingByProductRow & {
	subcategoryId: string;
};

/**
 * The same product breakdown as `getSpendingsByProductForUserInRange`, grouped
 * across several subcategories in one round trip instead of one query per
 * subcategory — for the dashboard loader's SSR preload of its initially
 * visible "By subcategory" rows, where `db` is a remote (Turso) connection and
 * each query is its own network round trip.
 */
export async function getSpendingsByProductForUserInSubcategories(
	userId: string,
	from: Date | undefined,
	to: Date | undefined,
	options: { subcategoryIds: string[] },
): Promise<SpendingByProductInSubcategoryRow[]> {
	// `inArray` resolves an empty array to `sql`false``, so an empty request
	// just returns no rows rather than erroring or matching everything.
	const conditions = [
		eq(receipts.userId, userId),
		inArray(productTypes.subcategoryId, options.subcategoryIds),
	];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const rows = await db
		.select({
			id: productTypes.id,
			name: productTypes.name,
			subcategoryId: productTypes.subcategoryId,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
			purchaseCount: sql<number>`count(${receiptItems.id})`,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.where(and(...conditions))
		.groupBy(productTypes.id, productTypes.name, productTypes.subcategoryId);

	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		subcategoryId: row.subcategoryId,
		totalCents: Number(row.totalCents ?? 0),
		purchaseCount: Number(row.purchaseCount ?? 0),
	}));
}

export interface PriceHistoryPurchases {
	purchases: PriceHistoryPurchase[];
	/**
	 * Per `productId`, how many of that product's purchases were left out
	 * because a `kg` line's receipt printed no weight — the count behind the
	 * plan's "N purchases aren't shown because their receipts don't include
	 * the weight." copy. Only that one reason is counted here; a row excluded
	 * for predating the breakdown columns is a different, unstated case.
	 */
	omittedForNoPrintedWeight: Map<string, number>;
}

/**
 * Every purchase line this user's "Price history" ([[price-history-plan]])
 * can plot — the raw material `buildPriceHistory` (`price-history.ts`) folds
 * into monthly per-store points, across every product in one round trip
 * rather than one query per `/prices` card.
 *
 * Excludes what that module could not price correctly:
 * - **No printed breakdown.** `grossPriceCents`/`unit` are null on a row saved
 *   before those columns existed (or, for `unit`, briefly between the two
 *   migrations that added them) — old rows are left out, not backfilled, same
 *   as the breakdown columns already are elsewhere.
 * - **A `kg` line with no printed weight.** `quantityPrinted` null there means
 *   the receipt gave no amount to divide by; the net `quantity` column
 *   defaults a missing amount to `1`, which would plot a fabricated €/kg.
 *   A `pieces` line with no printed count has no such problem — `quantity`'s
 *   default of `1` is the correct reading of "the receipt didn't say, so it
 *   was one" — so only `kg` lines are checked. Counted, not just dropped —
 *   see `omittedForNoPrintedWeight`.
 *
 * Not scoped to `pantryRelevant`: a household's price history is about what
 * it actually bought and paid for, food or not, the same reading the spend
 * breakdowns take before a food-only filter is layered on top.
 */
export async function getPriceHistoryPurchasesForUser(
	userId: string,
): Promise<PriceHistoryPurchases> {
	const rows = await db
		.select({
			productId: products.id,
			productName: products.rawName,
			storeName: stores.name,
			transactionDate: receipts.transactionDate,
			unit: receiptItems.unit,
			quantity: receiptItems.quantity,
			quantityPrinted: receiptItems.quantityPrinted,
			grossPriceCents: receiptItems.grossPriceCents,
			discountCents: receiptItems.discountCents,
			loyaltyDiscountCents: receiptItems.loyaltyDiscountCents,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(
			and(
				eq(receipts.userId, userId),
				isNotNull(receiptItems.grossPriceCents),
				isNotNull(receiptItems.unit),
			),
		);

	const purchases: PriceHistoryPurchase[] = [];
	const omittedForNoPrintedWeight = new Map<string, number>();
	for (const row of rows) {
		// Narrowed by the `where` above; re-checked because Drizzle's column
		// types stay nullable regardless of the SQL filter.
		if (row.grossPriceCents === null || row.unit === null) continue;
		if (row.unit === "kg" && row.quantityPrinted === null) {
			omittedForNoPrintedWeight.set(
				row.productId,
				(omittedForNoPrintedWeight.get(row.productId) ?? 0) + 1,
			);
			continue;
		}
		// Defends the division in `price-history.ts` the same way `toNetLine`
		// guards it: a non-positive quantity is not a real amount to divide by,
		// whatever a bad extraction printed.
		if (row.quantity <= 0) continue;

		purchases.push({
			productId: row.productId,
			productName: row.productName,
			storeName: row.storeName,
			transactionDate: row.transactionDate,
			unit: row.unit,
			quantity: row.quantity,
			grossPriceCents: row.grossPriceCents,
			discountCents: row.discountCents ?? 0,
			loyaltyDiscountCents: row.loyaltyDiscountCents ?? 0,
		});
	}
	return { purchases, omittedForNoPrintedWeight };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type ReceiptLine = ExtractedReceipt["receipt"]["items"][number];

async function findOrCreateStore(
	tx: Tx,
	store: ExtractedReceipt["store"],
): Promise<string> {
	const name = canonicalStoreName(store.name);
	const { address } = store;

	// Match the name case- and accent-insensitively (see `normalizeStoreName`):
	// `name` is already uppercased by `canonicalStoreName` above, but a row
	// written before that existed can still carry title-cased or accent-varied
	// spelling — "MERCADONA" must still resolve to an existing "Mercadona" row,
	// and "MINIPREÇO" to "Minipreço" — or the shop fragments into two rows and
	// defeats `findPossibleDuplicateReceipt`. The address, when the model read
	// one, still has to match exactly. Filtered in JS rather than SQL because
	// SQLite's `lower()` cannot fold "Ç"; the candidate set is one address's
	// rows, or the addressless ones, which stays small at this app's volume.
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
 * The product a line's own name and classification name, walking the taxonomy
 * and creating whatever level is missing. Only find-or-creates: an existing
 * row at any level is reused as-is, never updated.
 */
async function findOrCreateClassifiedProduct(
	tx: Tx,
	item: ReceiptLine,
): Promise<{ id: string; created: boolean }> {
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
	return findOrCreateProduct(tx, productTypeId, item.rawName);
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
	item: ReceiptLine,
	storeId: string,
): Promise<string> {
	// An empty key would collapse every unnameable line onto one product, so
	// those lines skip the cascade and fall back to the pre-alias behaviour.
	const normalizedName = normalizeProductName(item.rawName);

	if (normalizedName !== "") {
		const aliased = await findAliasedProduct(tx, normalizedName, storeId);
		if (aliased !== null) return aliased;
	}

	const product = await findOrCreateClassifiedProduct(tx, item);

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
 * Every product type name already stored, grouped by its subcategory's own
 * id (`${categoryId}:${subcategoryKey}` — see `subcategoryIdFor` in
 * `receipt-taxonomy.ts`).
 *
 * Feeds the review screen's product-type suggestions. Product types have no
 * canonical vocabulary (see `findOrCreateProductType`'s doc comment) — this
 * only offers reuse of spellings already invented for a subcategory, so
 * "Whole Milk" typed once doesn't drift into "whole milk" next time.
 *
 * Not scoped by `userId`, for the same reason `listSubcategoryNamesByCategory`
 * isn't: `product_types` is a global taxonomy table alongside
 * `subcategories`, `categories`, `stores` and `products` — a property of the
 * retail world, not of a household, carrying no personal data.
 */
export async function listProductTypeNamesBySubcategory(): Promise<
	Record<string, string[]>
> {
	const rows = await db
		.select({
			subcategoryId: productTypes.subcategoryId,
			name: productTypes.name,
		})
		.from(productTypes);

	const bySubcategory: Record<string, string[]> = {};
	for (const row of rows) {
		const names = bySubcategory[row.subcategoryId] ?? [];
		names.push(row.name);
		bySubcategory[row.subcategoryId] = names;
	}
	return bySubcategory;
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

/**
 * The transaction date a receipt may be written with, or a thrown error. The
 * persistence boundary for both a first save and an edit — neither the review
 * action nor the edit action is trusted to have checked.
 */
function persistableTransactionDate(raw: string): Date {
	// The review and edit actions already turn away a payload whose date won't
	// parse, but this is the persistence boundary: an unparseable date binds
	// NaN into the write and corrupts the row's `transaction_date` (or fails
	// it), so enforce it here too regardless of caller.
	const transactionDate = new Date(raw);
	if (Number.isNaN(transactionDate.getTime())) {
		throw new Error(
			`Cannot persist receipt: unparseable transaction date ${JSON.stringify(raw)}`,
		);
	}

	// Same reasoning one step further: a date that parses but names an
	// impossible year is a misread, and it is worse than a bad row on its own —
	// it becomes the earliest receipt on record and drags the dashboard's "All
	// time" and "By month" anchors across centuries with it. The actions refuse
	// it with a message the user can act on; this is the floor under any caller
	// that never goes through them.
	const yearCheck = checkTransactionYear(raw);
	if (!yearCheck.inRange) {
		throw new Error(
			`Cannot persist receipt: transaction date ${JSON.stringify(
				raw,
			)} is outside ${yearCheck.minYear}–${yearCheck.maxYear}`,
		);
	}

	return transactionDate;
}

/** Writes one `receipt_items` row for a line already resolved to a product. */
async function insertReceiptItem(
	tx: Tx,
	receiptId: string,
	productId: string,
	item: ReceiptLine,
): Promise<void> {
	// `quantity`/`unitPriceCents`/`totalPriceCents` stay net — nothing that
	// reads them (the dashboard, `toNetLine`'s own callers) expects a discount
	// folded in. The printed decomposition behind that net figure is written
	// alongside it instead of being discarded.
	const net = toNetLine(item);

	await tx.insert(receiptItems).values({
		id: randomUUID(),
		receiptId,
		productId,
		quantity: net.quantity,
		unitPriceCents: net.unitPriceCents,
		totalPriceCents: net.totalPriceCents,
		pantryRelevant: item.pantryRelevant !== false,
		grossPriceCents: item.grossPriceCents,
		// `?? 0` guards the same pre-existing-shape gap `toNetLine` guards: a
		// `pending_receipts` row written by the previous deploy has no discount.
		discountCents: item.discountCents ?? 0,
		taxClass: item.taxClass,
		taxRatePercent: item.taxRatePercent,
		originalUnitPriceCents: item.originalUnitPriceCents ?? null,
		loyaltyDiscountCents: item.loyaltyDiscountCents ?? null,
		discountPercent: item.discountPercent ?? null,
		unit: item.unit,
		quantityPrinted: item.quantity,
	});
}

export async function persistExtractedReceipts(
	extracted: { data: ExtractedReceipt; source: ReceiptSource }[],
	userId: string,
): Promise<void> {
	for (const { data: receiptData, source } of extracted) {
		await db.transaction(async (tx) => {
			const storeId = await findOrCreateStore(tx, receiptData.store);
			const transactionDate = persistableTransactionDate(
				receiptData.receipt.transactionDate,
			);

			const [receiptRow] = await tx
				.insert(receipts)
				.values({
					id: randomUUID(),
					userId,
					storeId,
					transactionDate,
					totalPaidCents: receiptData.receipt.totalPaidCents,
					currency: receiptData.receipt.currency,
					sourcePublicId: source.publicId,
					sourceFilename: source.filename,
					sourceContentType: source.contentType,
				})
				.returning();

			for (const item of receiptData.receipt.items) {
				const productId = await resolveProduct(tx, item, storeId);
				await insertReceiptItem(tx, receiptRow.id, productId, item);
			}
		});
	}
}

/**
 * The product a line *as the user left it* names — the edit path's resolver.
 *
 * Walks the taxonomy with the line's own category, subcategory, product type
 * and printed name (`findOrCreateClassifiedProduct`), and deliberately never
 * consults or writes `product_aliases`:
 *
 * - **Not read,** because an alias hit discards the line's classification
 *   (see `resolveProduct`). On a first save that is the point; on an edit it
 *   would silently undo the very category fix the user just made, re-pointing
 *   the line at the product the alias already names.
 * - **Not written,** because an alias is global — it decides every future scan
 *   of that spelling, for every user. Whether a post-save fix should teach it
 *   is an open decision, so an edit leaves it alone.
 *
 * That applies to a line *added* during an edit too, though it has no earlier
 * classification to protect: it can land on a different product row than an
 * alias would have picked. Accepted for now — the form can't tell the server
 * which lines are new, and the fix belongs with the alias decision.
 *
 * All four taxonomy tables are global, so nothing here updates a row. An untouched line lands back on the product it already
 * pointed at — `getReceiptForUser` reads the name and classification off that
 * very product, and every id here is derived from exactly those.
 */
async function resolveEditedProduct(
	tx: Tx,
	item: ReceiptLine,
): Promise<string> {
	const product = await findOrCreateClassifiedProduct(tx, item);
	return product.id;
}

/**
 * Overwrites a saved receipt with an edited copy, in one userId-scoped
 * transaction: store, date and total on the `receipts` row, and every line
 * replaced. Currency and the source-file columns are left as they were — the
 * edit form cannot change either.
 *
 * Lines are replaced rather than diffed: `receipt_items` has no identity the
 * form could carry (a line's id never leaves the server), and a delete +
 * re-insert inside the transaction is indistinguishable from a diff to every
 * reader. Products a line stops pointing at are left behind; they are global
 * rows, not this user's to delete.
 *
 * Returns whether a matching receipt existed, so the route can 404 a missing
 * or someone-else's id. Throws on an unpersistable date, before anything is
 * written.
 */
export async function updateReceiptForUser(
	userId: string,
	id: string,
	edited: ExtractedReceipt,
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({ id: receipts.id })
			.from(receipts)
			.where(and(eq(receipts.id, id), eq(receipts.userId, userId)))
			.limit(1);
		if (!row) return false;

		const transactionDate = persistableTransactionDate(
			edited.receipt.transactionDate,
		);
		const storeId = await findOrCreateStore(tx, edited.store);

		await tx
			.update(receipts)
			.set({
				storeId,
				transactionDate,
				totalPaidCents: edited.receipt.totalPaidCents,
			})
			.where(and(eq(receipts.id, id), eq(receipts.userId, userId)));

		// Scoped by receipt alone, like `deleteReceiptForUser`'s: `receipt_items`
		// has no user column, and the ownership check above — in this same
		// transaction — is what makes `id` this user's. Keep the two together.
		await tx.delete(receiptItems).where(eq(receiptItems.receiptId, id));
		for (const item of edited.receipt.items) {
			const productId = await resolveEditedProduct(tx, item);
			await insertReceiptItem(tx, id, productId, item);
		}

		return true;
	});
}
