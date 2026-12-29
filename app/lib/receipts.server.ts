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
	lte,
	ne,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { deleteReceiptFile } from "~/lib/cloudinary.server";
import { monthKeyOf } from "~/lib/date-range";
import type { ExtractedReceipt, ExtractionRecord } from "~/lib/openai.server";
import { asPacksSold, storedPackSize } from "~/lib/pack-size";
import type { MonthlySpendRow } from "~/lib/period-comparison";
import {
	type PriceHistoryPurchase,
	withoutUnweighedPacks,
} from "~/lib/price-history";
import {
	type AddedNames,
	addedProductKey,
	isOldProductId,
	productKeyOf,
	type StoredProduct,
	storedProductKey,
} from "~/lib/product-filing";
import { listedProduct, listedProductNamed } from "~/lib/product-list";
import { normalizeProductName } from "~/lib/product-name";
import {
	type Filing,
	fileItem,
	taxonomyInserts,
} from "~/lib/product-rows.server";
import {
	type ReceiptDraft,
	type ReceiptItemDraft,
	setItemProduct,
	toExtractedReceipt,
} from "~/lib/receipt-draft";
import { toNetLine } from "~/lib/receipt-net-price";
import {
	type CategoryId,
	canonicalizeSubcategory,
	isNotFood,
	isValidCategoryId,
	NOT_FOOD_SUBCATEGORY,
	subcategoryById,
	subcategoryIdFor,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import type { SearchRow } from "~/lib/receipts-search";
import { isMeasuredUnit, type ReconciliationUnit } from "~/lib/reconciliation";
import type { TypedPackSize } from "~/lib/remembered-pack-sizes";
import { checkTransactionYear } from "~/lib/review-date-plausibility";
import type { ItemElsewhere } from "~/lib/same-item";
import { isUnanswered, pickOf } from "~/lib/scan-pick";
import type { StoreSpendInput } from "~/lib/store-chain";
import { canonicalStoreName, normalizeStoreName } from "~/lib/store-name";
import {
	type WriteStatement,
	writeAtomically,
} from "~/lib/write-atomically.server";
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
	receiptExtractions,
} = schema;

/** The columns `product-filing.ts` tells a stored product by. */
const STORED_PRODUCT = {
	id: productTypes.id,
	name: productTypes.name,
	subcategoryId: productTypes.subcategoryId,
	userId: productTypes.userId,
	nameKey: productTypes.nameKey,
};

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
	/** Store ids already resolved from a `?chain=` filter — see `storeIdsForUser`. An empty array matches no receipts, distinct from `undefined`'s "no store filter". */
	storeIds?: string[];
	/** The receipts a search found — see `searchReceipts`. An empty array matches none. */
	receiptIds?: string[];
}

/**
 * The store ids a `?chain=` filter resolves to, for `ReceiptListFilter.storeIds`.
 *
 * Resolved against the stores this user has actually bought from, not the
 * whole `stores` table: a user's distinct stores are a small set, so folding
 * `predicate` over that set in JS is cheap and lets the caller use `chainOf`,
 * which SQLite can't compute — same as `resolveStore` and `findPossibleDuplicateReceipt` already do.
 */
export async function storeIdsForUser(
	userId: string,
	predicate: (store: { name: string; address: string | null }) => boolean,
): Promise<string[]> {
	const rows = await db
		.selectDistinct({
			id: stores.id,
			name: stores.name,
			address: stores.address,
		})
		.from(receipts)
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(eq(receipts.userId, userId));
	return rows.filter(predicate).map((row) => row.id);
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
	if (filter.receiptIds !== undefined)
		conditions.push(inArray(receipts.id, filter.receiptIds));
	return conditions;
}

export type ReceiptListRow = {
	id: string;
	storeName: string;
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	sourcePublicId: string | null;
	sourceContentType: string | null;
};

export type ReceiptListPage = {
	rows: ReceiptListRow[];
	/** Whether a further page exists past the ones returned. */
	hasMore: boolean;
};

export const RECEIPTS_PAGE_SIZE = 30;

/**
 * The first `pages` pages of a user's saved receipts, newest first — the
 * `/receipts` list, whose "Load more" link asks for one page more each time
 * (`?pages=N`) rather than carrying a cursor, so the URL alone says what is on
 * screen and a refresh or a shared link renders the same rows.
 *
 * Ordered by `(transactionDate, id)` both descending, so same-day receipts
 * keep a stable order across reloads. Served by
 * `receipts_user_id_transaction_date_idx`.
 */
export async function listReceiptsForUser(
	userId: string,
	filter: ReceiptListFilter & { pages?: number; pageSize?: number } = {},
): Promise<ReceiptListPage> {
	const limit = (filter.pages ?? 1) * (filter.pageSize ?? RECEIPTS_PAGE_SIZE);
	const conditions = receiptListConditions(userId, filter);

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

	return {
		rows: page.map((row) => ({ ...row, itemCount: Number(row.itemCount) })),
		hasMore,
	};
}

/**
 * Every item on the receipts a filter covers, newest receipt first in the
 * list's own order and then as printed, for `searchReceipts` to go through.
 *
 * All of them, on each search: the matching can't be done in SQL (see
 * `receipts-search.ts`). So this carries only what matching and the totals
 * need; `getItemsForUser` reads the rest for the few that are shown.
 */
export async function getSearchRowsForUser(
	userId: string,
	filter: ReceiptListFilter = {},
): Promise<SearchRow[]> {
	return db
		.select({
			itemId: receiptItems.id,
			totalPriceCents: receiptItems.totalPriceCents,
			receiptId: receipts.id,
			transactionDate: receipts.transactionDate,
			totalPaidCents: receipts.totalPaidCents,
			storeName: stores.name,
			storeAddress: stores.address,
			rawName: products.rawName,
			productTypeId: productTypes.id,
			productTypeName: productTypes.name,
			subcategoryId: subcategories.id,
			categoryId: subcategories.categoryId,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.where(and(...receiptListConditions(userId, filter)))
		.orderBy(
			desc(receipts.transactionDate),
			desc(receipts.id),
			// Unqualified `rowid` is ambiguous once other tables are joined in.
			sql`${receiptItems}.rowid`,
		);
}

/**
 * The display name of a product, for the `/receipts` filter chip — or `null`
 * for an id this account has never bought (a stale or hand-edited
 * `?productType=`), which the route reads as "ignore this filter" rather than a
 * 404. Only what the account has bought, as a product another account added is
 * nobody else's to read.
 */
export async function getProductTypeName(
	userId: string,
	id: string,
): Promise<string | null> {
	const [row] = await db
		.select({ name: productTypes.name })
		.from(productTypes)
		.innerJoin(products, eq(products.productTypeId, productTypes.id))
		.innerJoin(receiptItems, eq(receiptItems.productId, products.id))
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.where(and(eq(productTypes.id, id), eq(receipts.userId, userId)))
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
	subcategoryId: string;
	subcategoryName: string;
	productTypeId: string;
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
	unit: ReconciliationUnit | null;
	/** The receipt's own printed amount; null there too if it printed none. */
	quantityPrinted: number | null;
	/** A person's own pack size, `""` for a cleared one; null reads the name. */
	packSize: string | null;
};

export type ReceiptDetail = {
	id: string;
	storeName: string;
	storeAddress: string | null;
	transactionDate: Date;
	totalPaidCents: number;
	/** Signed; 0 for none — see `receipts.depositCents`. */
	depositCents: number;
	currency: string;
	sourcePublicId: string | null;
	sourceFilename: string | null;
	sourceContentType: string | null;
	items: ReceiptDetailItem[];
};

/** What `toDetailItem` needs read along with an item: the names it goes by. */
const ITEM_NAMES = {
	product: {
		columns: { rawName: true, productTypeId: true },
		with: { productType: { with: { subcategory: true } } },
	},
} as const;

type ItemWithNames = typeof receiptItems.$inferSelect & {
	product: Pick<typeof products.$inferSelect, "rawName" | "productTypeId"> & {
		productType: typeof productTypes.$inferSelect & {
			subcategory: typeof subcategories.$inferSelect;
		};
	};
};

/** A subcategory's name as it is today; the row has the one it was first saved with. */
const subcategoryNameOf = (row: { id: string; name: string }): string =>
	subcategoryById(row.id)?.name ?? row.name;

function toDetailItem(item: ItemWithNames): ReceiptDetailItem {
	return {
		id: item.id,
		rawName: item.product.rawName,
		categoryId: item.product.productType.subcategory.categoryId,
		subcategoryId: item.product.productType.subcategoryId,
		subcategoryName: subcategoryNameOf(item.product.productType.subcategory),
		productTypeId: item.product.productTypeId,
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
		packSize: item.packSize,
	};
}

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
				with: ITEM_NAMES,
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
		depositCents: row.depositCents,
		currency: row.currency,
		sourcePublicId: row.sourcePublicId,
		sourceFilename: row.sourceFilename,
		sourceContentType: row.sourceContentType,
		items: row.items.map(toDetailItem),
	};
}

/**
 * Some of a user's items in full, by id: what a search shows of the ones it
 * found. Someone else's id finds nothing, like one that doesn't exist.
 */
export async function getItemsForUser(
	userId: string,
	ids: string[],
): Promise<ReceiptDetailItem[]> {
	if (ids.length === 0) return [];
	const rows = await db.query.receiptItems.findMany({
		where: and(
			inArray(receiptItems.id, ids),
			inArray(
				receiptItems.receiptId,
				db
					.select({ id: receipts.id })
					.from(receipts)
					.where(eq(receipts.userId, userId)),
			),
		),
		with: ITEM_NAMES,
	});
	return rows.map(toDetailItem);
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
		await tx
			.delete(receiptExtractions)
			.where(
				and(
					eq(receiptExtractions.receiptId, id),
					eq(receiptExtractions.userId, userId),
				),
			);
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
 * Receipt spend and trips grouped by the store the user confirmed at
 * review — the raw material for "By store"
 * (`app/lib/store-chain.ts` folds the branch strings onto chains). Sums
 * `receipts.totalPaidCents`, the same column `getTotalsForUserInRange` sums, so
 * the store rows reconcile exactly with the period's total spend.
 *
 * A `leftJoin` with a `coalesce`d name, not an inner join: the `storeId`
 * foreign key means every receipt has a store today, but the reconciliation is
 * load-bearing, so this keeps a receipt in the aggregate even if that ever
 * stops being true rather than letting it vanish silently. Grouped by
 * name and address, both of which `chainOf` reads; one shop saved under two
 * addresses comes back as two rows and folds there.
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
			storeAddress: stores.address,
			totalCents: sql<number>`coalesce(sum(${receipts.totalPaidCents}), 0)`,
			receiptCount: sql<number>`count(*)`,
		})
		.from(receipts)
		.leftJoin(stores, eq(receipts.storeId, stores.id))
		.where(and(...conditions))
		.groupBy(storeName, stores.address);

	return rows.map((row) => ({
		storeName: row.storeName,
		storeAddress: row.storeAddress,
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
		subcategoryName: subcategoryNameOf({
			id: row.subcategoryId,
			name: row.subcategoryName,
		}),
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
	 * because a `kg` or `l` line's receipt printed no weight or volume — the
	 * count behind "N purchases aren't shown because their receipts don't
	 * include the weight or volume." Only that one reason is counted here; a
	 * row excluded for predating the breakdown columns is a different,
	 * unstated case.
	 */
	omittedForNoPrintedAmount: Map<string, number>;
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
 * - **A `kg` or `l` line with no printed amount.** `quantityPrinted` null there
 *   means the receipt gave no weight or volume to divide by; the net
 *   `quantity` column defaults a missing amount to `1`, which would plot a
 *   fabricated €/kg or €/l. A `pieces` line with no printed count has no such
 *   problem — `quantity`'s default of `1` is the correct reading of "the
 *   receipt didn't say, so it was one" — so only measured lines are checked.
 *   Counted, not just dropped — see `omittedForNoPrintedAmount`.
 * - **A pack sold as 1 kg that nobody weighed** (`withoutUnweighedPacks`). Not
 *   counted: a missing weight is normal for these, and nothing to act on.
 *
 * A pack whose size was read as a weight sold is counted as a pack
 * (`asPacksSold`), so its product has one history and not one of each kind.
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
			productTypeName: productTypes.name,
			subcategoryId: productTypes.subcategoryId,
			receiptId: receipts.id,
			storeName: stores.name,
			storeAddress: stores.address,
			transactionDate: receipts.transactionDate,
			unit: receiptItems.unit,
			quantity: receiptItems.quantity,
			quantityPrinted: receiptItems.quantityPrinted,
			packSize: receiptItems.packSize,
			unitPriceCents: receiptItems.unitPriceCents,
			grossPriceCents: receiptItems.grossPriceCents,
			discountCents: receiptItems.discountCents,
			loyaltyDiscountCents: receiptItems.loyaltyDiscountCents,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(
			and(
				eq(receipts.userId, userId),
				isNotNull(receiptItems.grossPriceCents),
				isNotNull(receiptItems.unit),
			),
		);

	const purchases: PriceHistoryPurchase[] = [];
	const omittedForNoPrintedAmount = new Map<string, number>();
	for (const row of rows) {
		// Narrowed by the `where` above; re-checked because Drizzle's column
		// types stay nullable regardless of the SQL filter.
		if (row.grossPriceCents === null || row.unit === null) continue;
		if (isMeasuredUnit(row.unit) && row.quantityPrinted === null) {
			omittedForNoPrintedAmount.set(
				row.productId,
				(omittedForNoPrintedAmount.get(row.productId) ?? 0) + 1,
			);
			continue;
		}
		// Defends the division in `price-history.ts` the same way `toNetLine`
		// guards it: a non-positive quantity is not a real amount to divide by,
		// whatever a bad extraction printed.
		if (row.quantity <= 0) continue;
		// A negative line — a deposit refund voucher, say — is money back, not
		// a price paid for something, and has no place on a price chart.
		if (row.grossPriceCents < 0) continue;

		// Net once anything came off the line (`toNetLine`), so it's the
		// printed price only when nothing did.
		const printedUnitPriceCents = row.discountCents ? null : row.unitPriceCents;
		const sold = asPacksSold({
			rawName: row.productName,
			unit: row.unit,
			quantity: row.quantity,
			unitPriceCents: printedUnitPriceCents,
			grossPriceCents: row.grossPriceCents,
		});
		purchases.push({
			productId: row.productId,
			productName: row.productName,
			productTypeName: row.productTypeName,
			subcategoryId: row.subcategoryId,
			receiptId: row.receiptId,
			storeName: row.storeName,
			storeAddress: row.storeAddress,
			transactionDate: row.transactionDate,
			unit: sold.unit,
			quantity: sold.quantity ?? row.quantity,
			packSize: row.packSize,
			printedUnitPriceCents: sold.unitPriceCents,
			grossPriceCents: row.grossPriceCents,
			discountCents: row.discountCents ?? 0,
			loyaltyDiscountCents: row.loyaltyDiscountCents ?? 0,
		});
	}
	return {
		purchases: withoutUnweighedPacks(purchases),
		omittedForNoPrintedAmount,
	};
}

/**
 * Every size this user typed on a saved item, or cleared, newest purchase
 * first — what a review starts from when a receipt prints none
 * (`withRememberedPackSizes`).
 */
export async function getTypedPackSizesForUser(
	userId: string,
): Promise<TypedPackSize[]> {
	const rows = await db
		.select({
			productName: products.rawName,
			storeName: stores.name,
			storeAddress: stores.address,
			packSize: receiptItems.packSize,
			quantity: receiptItems.quantity,
			grossPriceCents: receiptItems.grossPriceCents,
		})
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.innerJoin(stores, eq(receipts.storeId, stores.id))
		.where(and(eq(receipts.userId, userId), isNotNull(receiptItems.packSize)))
		.orderBy(desc(receipts.transactionDate), desc(sql`${receiptItems}.rowid`));
	return rows.flatMap(({ packSize, ...row }) =>
		packSize === null ? [] : [{ ...row, packSize }],
	);
}

type ReceiptLine = ExtractedReceipt["receipt"]["items"][number];

/** A column list for a raw `insert … select`, named from the schema. */
function columnList(...columns: { name: string }[]): SQL {
	return sql.join(
		columns.map((column) => sql.identifier(column.name)),
		sql`, `,
	);
}

/**
 * The store row a receipt's shop resolves to: an existing row's id, or a fresh
 * id with the row to write for it in the save's batch.
 */
export async function resolveStore(
	store: ExtractedReceipt["store"],
): Promise<{ id: string; insert: typeof stores.$inferInsert | null }> {
	const existing = await findStore(store);
	if (existing) {
		return { id: existing.id, insert: null };
	}

	const id = randomUUID();
	return {
		id,
		insert: {
			id,
			name: canonicalStoreName(store.name),
			address: store.address,
		},
	};
}

/**
 * The stored row a receipt's shop already has, or undefined — the read half of
 * `resolveStore`, which also serves the review loader's alias lookup without
 * creating a store for a review that may yet be discarded.
 */
async function findStore(
	store: ExtractedReceipt["store"],
): Promise<typeof stores.$inferSelect | undefined> {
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
	// still no unique constraint on the name, so two concurrent saves can both
	// miss here and both insert, one round trip apart; harmless at single-user
	// volume, and a one-off merge fixes it the same way.
	const key = normalizeStoreName(name);
	const candidates = await db
		.select()
		.from(stores)
		.where(
			address === null ? isNull(stores.address) : eq(stores.address, address),
		);
	return key
		? candidates.find((row) => normalizeStoreName(row.name) === key)
		: undefined;
}

/** An account's added product, as saving needs it. */
type AddedProduct = Pick<
	typeof productTypes.$inferSelect,
	"name" | "subcategoryId"
> & { nameKey: string };

/**
 * Every product an account has added (`product_types`), by its name key, or
 * with `only: "used"` the ones an item on its receipts is.
 */
async function readAddedProducts(
	userId: string,
	only?: "used",
): Promise<Map<string, AddedProduct>> {
	const onReceipts = db
		.select({ id: products.productTypeId })
		.from(receiptItems)
		.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.innerJoin(products, eq(receiptItems.productId, products.id))
		.where(eq(receipts.userId, userId));
	const rows = await db
		.select({
			name: productTypes.name,
			nameKey: productTypes.nameKey,
			subcategoryId: productTypes.subcategoryId,
		})
		.from(productTypes)
		.where(
			and(
				eq(productTypes.userId, userId),
				only === "used" ? inArray(productTypes.id, onReceipts) : undefined,
			),
		)
		.orderBy(asc(productTypes.name));
	return new Map(
		rows.map((row): [string, AddedProduct] => {
			const nameKey = row.nameKey ?? subcategoryKey(row.name);
			return [nameKey, { ...row, nameKey }];
		}),
	);
}

/**
 * What the review and edit pages offer beside the product list: the account's
 * own, while a receipt of theirs has one. So one added by mistake is no longer
 * offered once its items are something else. Its row stays, and saving an item
 * under that name again brings it back.
 */
export async function listAddedProductNames(
	userId: string,
): Promise<AddedNames> {
	const names: AddedNames = {};
	for (const { name, subcategoryId } of (
		await readAddedProducts(userId, "used")
	).values()) {
		names[subcategoryId] = [...(names[subcategoryId] ?? []), name];
	}
	return names;
}

/** The one subcategory whose items aren't food (`isNotFood`), by its id. */
const NOT_FOOD_ID = subcategoryIdFor("OTHER", NOT_FOOD_SUBCATEGORY);

/** The product row for a printed name under a product type, as a subquery — null until one exists. */
export function productIdFor(
	productTypeId: string | SQL,
	rawName: string,
): SQL {
	return sql`(select ${products.id} from ${products} where ${products.rawName} = ${rawName} and ${products.productTypeId} = ${productTypeId} limit 1)`;
}

/**
 * Creates the product row for a printed name under a product type, unless it
 * already exists.
 */
export function insertProductIfMissing(
	productTypeId: string | SQL,
	rawName: string,
): WriteStatement {
	return db.run(sql`insert into ${products} (${columnList(
		products.id,
		products.rawName,
		products.productTypeId,
	)})
		select ${randomUUID()}, ${rawName}, ${productTypeId}
		where ${productIdFor(productTypeId, rawName)} is null`);
}

/**
 * Teaches the global alias a first sighting, so the next sighting of the
 * spelling, by anyone at any store, resolves to the same product. Only for a
 * listed product: one an account added is nobody else's to learn.
 *
 * A global row that already names a listed product is kept, such as one a
 * concurrent save wrote since this save read the aliases. One that still names
 * an old product is pointed at this one instead: new scans no longer follow it.
 */
function teachGlobalAlias(
	normalizedName: string,
	productId: string | SQL,
): WriteStatement {
	return db
		.insert(productAliases)
		.values({ id: randomUUID(), normalizedName, productId })
		.onConflictDoUpdate({
			target: productAliases.normalizedName,
			targetWhere: sql`store_id is null and user_id is null`,
			set: { productId: sql`excluded.product_id` },
			// An old id is the only kind with a colon in it (`isOldProductId`).
			setWhere: sql`${productAliases.productId} in (select ${products.id} from ${products} where ${products.productTypeId} like '%:%')`,
		});
}

/**
 * Points this account's own alias for a name at a product, replacing any
 * earlier one — a fix, made on review or on edit, that follows only this
 * account's later scans.
 */
function upsertOwnAlias(
	userId: string,
	normalizedName: string,
	productId: string | SQL,
): WriteStatement {
	return db
		.insert(productAliases)
		.values({ id: randomUUID(), normalizedName, userId, productId })
		.onConflictDoUpdate({
			target: [productAliases.userId, productAliases.normalizedName],
			targetWhere: sql`user_id is not null`,
			set: { productId: sql`excluded.product_id` },
		});
}

/** One alias that could apply to a save, and the product it names. */
type LearnedAlias = {
	normalizedName: string;
	/** Whose own fix this is, or null for a store-scoped or global row. */
	userId: string | null;
	storeId: string | null;
	productId: string;
	productType: StoredProduct;
	categoryId: string;
	subcategoryName: string;
};

/**
 * Every alias for these names that could apply to this account — its own rows
 * and the shared ones, at any store — with the product each names. Which of
 * them applies to a line is `learnedAliasesFor`'s call, once the store is
 * known.
 */
async function readLearnedAliases(
	userId: string,
	names: string[],
): Promise<LearnedAlias[]> {
	if (names.length === 0) return [];
	return db
		.select({
			normalizedName: productAliases.normalizedName,
			userId: productAliases.userId,
			storeId: productAliases.storeId,
			productId: productAliases.productId,
			productType: STORED_PRODUCT,
			categoryId: subcategories.categoryId,
			subcategoryName: subcategories.name,
		})
		.from(productAliases)
		.innerJoin(products, eq(productAliases.productId, products.id))
		.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.where(
			and(
				inArray(productAliases.normalizedName, names),
				or(isNull(productAliases.userId), eq(productAliases.userId, userId)),
				// No shared row names an added product. This is what would keep one
				// that did from showing another account's.
				or(isNull(productTypes.userId), eq(productTypes.userId, userId)),
			),
		);
}

/**
 * The aliases that apply at a store, per name, most specific first: the
 * account's own fix, then the store's row, then the global one. `rows` is
 * already limited to this account by `readLearnedAliases`; `storeId` is
 * undefined for a store nothing has been saved at yet.
 */
function learnedAliasesFor(
	rows: LearnedAlias[],
	storeId: string | undefined,
): Map<string, LearnedAlias[]> {
	const rank = (row: LearnedAlias) =>
		row.userId !== null ? 0 : row.storeId !== null ? 1 : 2;
	const byName = new Map<string, LearnedAlias[]>();
	for (const row of rows) {
		if (row.storeId !== null && row.storeId !== storeId) continue;
		const list = byName.get(row.normalizedName) ?? [];
		list.push(row);
		byName.set(row.normalizedName, list);
	}
	for (const list of byName.values()) {
		list.sort((a, b) => rank(a) - rank(b));
	}
	return byName;
}

/**
 * Whether an alias has a say about an item. The account's own always does. A
 * shared one that names an old product doesn't, for an item scanned since there
 * is a list (`scanPick`): the scan then made that product's name up, and its
 * pick now is the better answer.
 */
function appliesTo(
	alias: { own: boolean; isOld: boolean },
	item: ReceiptLine,
): boolean {
	return alias.own || !alias.isOld || item.scanPick === undefined;
}

/**
 * An alias a save can land a line on: the product, as an id already stored or
 * as a subquery for one this same batch creates, and what that product is.
 */
type AliasTarget = {
	productId: string | SQL;
	/** Its key, see `product-filing.ts`. */
	key: string;
	own: boolean;
	/** Whether it is filed under an old product, whatever its key. */
	isOld: boolean;
};

/** A save's applicable aliases, as the targets it resolves lines against. */
function aliasTargets(
	learned: Map<string, LearnedAlias[]>,
	isAdded: (nameKey: string) => boolean,
): Map<string, AliasTarget[]> {
	const targets = new Map<string, AliasTarget[]>();
	for (const [name, rows] of learned) {
		targets.set(
			name,
			rows.map((row) => ({
				productId: row.productId,
				key: storedProductKey(row.productType, isAdded),
				own: row.userId !== null,
				isOld: isOldProductId(row.productType.id),
			})),
		);
	}
	return targets;
}

/** What a save carries from line to line. */
type Save = {
	receiptId: string | SQL;
	userId: string;
	/** What the account has added, by name key. Kept up to date as lines move or add one. */
	added: Map<string, Pick<AddedProduct, "subcategoryId">>;
	/** The products the edited receipt's items are filed under. None on a first save. */
	currentKeys: ReadonlySet<string>;
	/** Updated in place, so a spelling repeated further down the receipt follows what this line taught. */
	targets: Map<string, AliasTarget[]>;
	/** Collects what `taxonomyInserts` has to write. */
	filings: Filing[];
	/** Collects what has to run once every line is written. */
	after: WriteStatement[];
};

/**
 * An added product has one home, so filing an item somewhere else moves every
 * item of it. Whether an item is food is kept on the item, so when that move is
 * into or out of "Not Food", all of them have to be told.
 */
function moveFoodFlags(filing: Filing, { added, after }: Save): void {
	if (!filing.isAdded || !filing.rows) return;
	const { nameKey, subcategoryId } = filing.rows.productType;
	if (!nameKey) return;
	const before = added.get(nameKey);
	added.set(nameKey, { subcategoryId });
	if (!before) return;
	const isFood = subcategoryId !== NOT_FOOD_ID;
	if ((before.subcategoryId !== NOT_FOOD_ID) === isFood) return;
	after.push(
		db
			.update(receiptItems)
			.set({ pantryRelevant: isFood })
			.where(
				sql`${receiptItems.productId} in (select ${products.id} from ${products} where ${products.productTypeId} = ${filing.productTypeId})`,
			),
	);
}

/**
 * The writes that save one line under the classification it arrives with —
 * which, from review or edit, is the one the user left it with. The alias
 * table decides *which product row* the line lands on, never *what it is*:
 *
 * - **Agrees.** The first alias that applies names the same product: the line
 *   lands on its row, and nothing else is written. This is what collapses
 *   `BANANA KG` and `Banana` onto one row, and since the review screen opens
 *   with the alias's classification already filled in
 *   (`withLearnedClassifications`), it is the usual case. An alias that still
 *   has the product under its old id is moved to the one it has now, which is
 *   not a fix: it stays whoever's it was.
 * - **Your answer.** The line is another product than the first alias says, or
 *   than the scan picked, or it was picked by hand (`scanPick.answered`) and all
 *   there is to agree with is a shared alias. It lands on a row of its own
 *   product — an alias's, when one agrees, or its own printed name's — and this
 *   account's own alias is pointed there, so its next scan of the spelling
 *   follows and doesn't ask. Nobody else's scans change.
 * - **Untouched.** The line is still what the scan picked, or what this account
 *   had answered when the page was opened. An alias that says something else was
 *   learned since, so it stands.
 * - **First sighting.** No alias applies: the line lands on its own row and
 *   teaches the global alias. A product the account added is taught to that
 *   account alone, and an old one to nobody.
 *
 * An empty key would collapse every unnameable line onto one product, so those
 * lines skip the alias table and resolve by their printed name and
 * classification alone.
 */
function lineWrites(item: ReceiptLine, save: Save): WriteStatement[] {
	const { receiptId, userId, targets } = save;
	const normalizedName = normalizeProductName(item.rawName);
	const learned =
		normalizedName === "" ? [] : (targets.get(normalizedName) ?? []);
	const known = learned.filter((target) => appliesTo(target, item));
	const [first] = known;

	const filing = fileItem(
		item,
		userId,
		new Set([...save.currentKeys, ...known.map((target) => target.key)]),
	);
	const { key } = filing;
	// Still under the product's old id, though it has another now.
	const outdated = (target: AliasTarget) =>
		target.isOld && !isOldProductId(target.key);

	const agreeing = known.find(
		(target) => target.key === key && !outdated(target),
	);
	// An added product is written even when it is there already, as the item may
	// have moved it to another subcategory.
	if (!agreeing || filing.isAdded) save.filings.push(filing);
	moveFoodFlags(filing, save);
	const saved = { ...item, pantryRelevant: filing.pantryRelevant };
	const { scanPick } = item;
	const isAnswer = scanPick?.answered === true;
	const isUntouched = !isAnswer && scanPick?.productId === key;
	const isFix =
		!isUntouched &&
		(first === undefined
			? scanPick !== undefined
			: first.key !== key || (isAnswer && !first.own));
	if (first !== undefined && first === agreeing && !isFix) {
		return [insertReceiptItem(receiptId, first.productId, saved)];
	}

	const writes: WriteStatement[] = [];
	if (!agreeing) {
		writes.push(insertProductIfMissing(filing.productTypeId, item.rawName));
	}
	const productId =
		agreeing?.productId ?? productIdFor(filing.productTypeId, item.rawName);

	const isOvertaken = isUntouched && first !== undefined && first.key !== key;
	if (normalizedName !== "" && !isOvertaken) {
		const teach = (own: boolean) => {
			writes.push(
				own
					? upsertOwnAlias(userId, normalizedName, productId)
					: teachGlobalAlias(normalizedName, productId),
			);
			targets.set(normalizedName, [
				{ productId, key, own, isOld: isOldProductId(key) },
				...(targets.get(normalizedName) ?? []).filter((target) =>
					own ? !target.own : target.own || !target.isOld,
				),
			]);
		};
		const firstSighting = first === undefined || (!isFix && !first.own);
		if (firstSighting && !filing.isAdded && !isOldProductId(key)) teach(false);
		if (isFix || filing.isAdded || first?.own) teach(true);
	}

	writes.push(insertReceiptItem(receiptId, productId, saved));
	return writes;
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
 * one shop fold together (as `buildChainBreakdown` does for the dashboard). The
 * name is folded for case and accents here, which that view does only for a
 * known chain, so a pair of `stores` rows for an independent shop differing only
 * in case — possible only from data written before this check existed — stays
 * split there until it is merged.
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
 * How a receipt about to be saved was extracted, for its `receipt_extractions`
 * row: the pending row's record and how its file arrived.
 */
export type ReceiptExtraction = {
	record: ExtractionRecord;
	source: "upload" | "email";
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

/** Writes one `receipt_items` row for a line whose product (and, on an edit, receipt) a subquery resolves. */
export function insertReceiptItem(
	receiptId: string | SQL,
	productId: string | SQL,
	item: ReceiptLine,
): WriteStatement {
	// `quantity`/`unitPriceCents`/`totalPriceCents` stay net — nothing that
	// reads them (the dashboard, `toNetLine`'s own callers) expects a discount
	// folded in. The printed decomposition behind that net figure is written
	// alongside it instead of being discarded.
	const net = toNetLine(item);

	return db.insert(receiptItems).values({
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
		packSize: storedPackSize(item),
	});
}

/**
 * Saves each extracted receipt with its lines, one atomic batch per receipt.
 * Two round trips a receipt however many lines it has: the store candidates,
 * the lines' learned aliases and the account's added products, read together,
 * then the batch (`writeAtomically`).
 *
 * Every line is saved under the classification it arrives with — from review,
 * the one the user left it with. The alias table only picks which product row
 * a line lands on, and learns from the save: a first sighting teaches the
 * global alias, a disagreement writes this account's own (`lineWrites`).
 * Layer 0 (`normalizeProductName`) is what makes two spellings one name.
 *
 * It used to be the other way round: an alias hit discarded the line's
 * classification, so a category picked on review was silently replaced by
 * whatever the alias had learned first.
 *
 * A receipt that comes with its `extraction` gets its `receipt_extractions`
 * row in the same batch, so a saved receipt never lacks the record of how it
 * was read.
 */
export async function persistExtractedReceipts(
	extracted: {
		data: ExtractedReceipt;
		source: ReceiptSource;
		/** Omitted for a pending row written before extractions were recorded. */
		extraction?: ReceiptExtraction | null;
	}[],
	userId: string,
): Promise<void> {
	for (const { data: receiptData, source, extraction } of extracted) {
		const transactionDate = persistableTransactionDate(
			receiptData.receipt.transactionDate,
		);
		const { items } = receiptData.receipt;

		const [store, aliasRows, added] = await Promise.all([
			resolveStore(receiptData.store),
			readLearnedAliases(userId, lineNames(items)),
			readAddedProducts(userId),
		]);
		const isAdded = (nameKey: string) => added.has(nameKey);

		const receiptId = randomUUID();
		const save: Save = {
			receiptId,
			userId,
			added,
			currentKeys: new Set(),
			targets: aliasTargets(learnedAliasesFor(aliasRows, store.id), isAdded),
			filings: [],
			after: [],
		};
		const writes = items.flatMap((item) => lineWrites(item, save));

		await writeAtomically([
			...(store.insert ? [db.insert(stores).values(store.insert)] : []),
			...taxonomyInserts(save.filings),
			db.insert(receipts).values({
				id: receiptId,
				userId,
				storeId: store.id,
				transactionDate,
				totalPaidCents: receiptData.receipt.totalPaidCents,
				depositCents: receiptData.receipt.depositCents ?? 0,
				currency: receiptData.receipt.currency,
				sourcePublicId: source.publicId,
				sourceFilename: source.filename,
				sourceContentType: source.contentType,
			}),
			...(extraction
				? [insertReceiptExtraction(receiptId, userId, extraction)]
				: []),
			...writes,
			...save.after,
		]);
	}
}

/** The saved receipt's record of how it was extracted — see `receiptExtractions`. */
function insertReceiptExtraction(
	receiptId: string,
	userId: string,
	{ record, source }: ReceiptExtraction,
): WriteStatement {
	return db.insert(receiptExtractions).values({
		id: randomUUID(),
		receiptId,
		userId,
		createdAt: new Date(),
		extractionModel: record.extractionModel,
		extractionReasoningEffort: record.extractionReasoningEffort,
		extractionPromptHash: record.extractionPromptHash,
		classificationModel: record.classificationModel,
		classificationPromptHash: record.classificationPromptHash,
		extractionOutput: record.extractionOutput,
		classificationOutput: record.classificationOutput,
		source,
	});
}

/** The distinct, nameable alias keys of a receipt's lines. */
function lineNames(items: ReceiptLine[]): string[] {
	return [
		...new Set(
			items
				.map((item) => normalizeProductName(item.rawName))
				.filter((name) => name !== ""),
		),
	];
}

/** The fields of an item that say which product it is. */
type Classification = Pick<
	ReceiptLine,
	"category" | "subcategory" | "productType" | "pantryRelevant"
>;

/** What an item shows for the product a key stands for, or null when it can't be shown. */
function classificationOf(
	key: string,
	stored: { categoryId: string; subcategoryName: string; name: string },
	added: ReadonlyMap<string, AddedProduct>,
): Classification | null {
	const listed = listedProduct(key);
	if (listed) {
		const { category, subcategory, name } = listed;
		return classified(category, subcategory, name);
	}
	const own = [...added.values()].find(
		({ nameKey }) => addedProductKey(nameKey) === key,
	);
	const home = own && subcategoryById(own.subcategoryId);
	if (home) return classified(home.category, home.name, own.name);
	if (!isValidCategoryId(stored.categoryId)) return null;
	// A stored name off today's list (a row written before the list was frozen)
	// can't be shown: it would be a pair Save refuses.
	const subcategory = canonicalizeSubcategory(
		stored.categoryId,
		stored.subcategoryName,
	);
	return subcategory === null
		? null
		: classified(stored.categoryId, subcategory, stored.name);
}

/**
 * The food flag follows the subcategory the same way it does when the reviewer
 * picks one (`setItemProduct` in `receipt-draft.ts`): `OTHER / Not Food` is
 * non-food, anything else is food.
 */
const classified = (
	category: CategoryId,
	subcategory: string,
	productType: string,
): Classification => ({
	category,
	subcategory,
	productType,
	pantryRelevant: !isNotFood({ category, subcategory }),
});

/**
 * An extraction with each line's classification replaced by the one its
 * learned alias would save it under — this account's own fix first, then the
 * store's, then the global one — so the review screen opens on exactly what
 * Save will write, and a category changed there is a deliberate fix
 * (`lineWrites`). A line with no alias keeps the scan's answer, unless that is
 * a product to add that one of its
 * receipts already has.
 *
 * What the scan made of the name (`scanPick`) goes with it. An answer that is
 * the account's own is never questioned: it stands in for the scan's pick, with
 * nothing left to ask. A shared one is checked against the printed name like a
 * pick of the scan's.
 *
 * Read-only: a store the receipt names but nothing was saved at yet is not
 * created, it just has no store-scoped aliases.
 */
export async function withLearnedClassifications(
	extracted: ExtractedReceipt,
	userId: string,
): Promise<ExtractedReceipt> {
	const learned = await readLearned(extracted, userId);
	return {
		...extracted,
		receipt: {
			...extracted.receipt,
			items: extracted.receipt.items.map((item) => learned(item).item),
		},
	};
}

/**
 * A parked review as it was left, apart from two things that have moved on:
 *
 * - a question the account has answered on another receipt since is answered;
 * - a listed product in a review from before the list is shown under the name
 *   and in the home it has there, as Save puts it there. Not when Save leaves
 *   it, which is when it was learned as the old product (`fileItem`).
 */
export async function withParkedUpToDate(
	draft: ReceiptDraft,
	userId: string,
): Promise<ReceiptDraft> {
	const isOutdated = ({ item }: ReceiptItemDraft) =>
		isUnanswered(item.scanPick) ||
		(!item.scanPick && listedProductNamed(item.productType) !== undefined);
	if (!draft.items.some(isOutdated)) return draft;

	const learned = await readLearned(toExtractedReceipt(draft), userId);
	const upToDate = (entry: ReceiptItemDraft): ReceiptItemDraft => {
		if (!isOutdated(entry)) return entry;
		const { item, isOwn, keys } = learned(entry.item);
		if (isUnanswered(entry.item.scanPick)) {
			return isOwn ? { ...entry, item } : entry;
		}
		const listed = listedProductNamed(entry.item.productType);
		const key = productKeyOf(entry.item, () => false);
		const stays = key !== listed?.id && key !== null && keys.has(key);
		if (!listed || stays) return entry;
		const alone = { ...draft, items: [entry] };
		return setItemProduct(alone, entry.id, listed).items[0];
	};
	return { ...draft, items: draft.items.map(upToDate) };
}

/**
 * How to read an item of a receipt with what was learned about its name,
 * whether that came from the account itself, and every product (`keys`) the
 * name was learned as.
 */
async function readLearned(
	{ store: printedStore, receipt }: ExtractedReceipt,
	userId: string,
): Promise<
	(item: ReceiptLine) => {
		item: ReceiptLine;
		isOwn: boolean;
		keys: ReadonlySet<string>;
	}
> {
	const [store, aliasRows, added, used] = await Promise.all([
		findStore(printedStore),
		readLearnedAliases(userId, lineNames(receipt.items)),
		readAddedProducts(userId),
		readAddedProducts(userId, "used"),
	]);
	const learned = learnedAliasesFor(aliasRows, store?.id);
	const isAdded = (nameKey: string) => added.has(nameKey);

	return (item) => {
		const known = (
			learned.get(normalizeProductName(item.rawName)) ?? []
		).filter((row) =>
			appliesTo(
				{
					own: row.userId !== null,
					isOld: isOldProductId(row.productType.id),
				},
				item,
			),
		);
		const keys = new Set(
			known.map((row) => storedProductKey(row.productType, isAdded)),
		);
		const asScanned = { item, isOwn: false, keys };
		const [alias] = known;
		const suggested = item.scanPick?.suggested;
		// What was learned for this very name holds, whatever became of
		// that receipt. A product no receipt has any more isn't matched by its
		// name alone: that one is asked about, like any new one.
		const key = alias
			? storedProductKey(alias.productType, isAdded)
			: suggested && used.has(subcategoryKey(suggested.name))
				? addedProductKey(subcategoryKey(suggested.name))
				: null;
		if (key === null) return asScanned;
		const classification = classificationOf(
			key,
			{
				categoryId: alias?.categoryId ?? "",
				subcategoryName: alias?.subcategoryName ?? "",
				name: alias?.productType.name ?? "",
			},
			added,
		);
		if (classification === null) return asScanned;
		const { scanPick, ...rest } = item;
		const isOwn = alias?.userId !== null;
		const listed = listedProduct(key);
		const pick =
			listed && !isOwn ? pickOf(item.rawName, listed) : { productId: key };
		return {
			item: { ...rest, ...classification, ...(scanPick && { scanPick: pick }) },
			isOwn,
			keys,
		};
	};
}

/**
 * Every product on the user's receipts but one, once per receipt that has it:
 * what the editor of that one looks for the same item in (`same-item.ts`).
 *
 * All of them, as the names are compared in JS (`normalizeProductName`), which
 * SQLite can't run.
 */
export async function listItemsElsewhere(
	userId: string,
	receiptId: string,
): Promise<ItemElsewhere[]> {
	const [rows, added] = await Promise.all([
		db
			.selectDistinct({
				receiptId: receiptItems.receiptId,
				productId: products.id,
				rawName: products.rawName,
				productType: STORED_PRODUCT,
			})
			.from(receiptItems)
			.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
			.innerJoin(products, eq(receiptItems.productId, products.id))
			.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
			.where(and(eq(receipts.userId, userId), ne(receipts.id, receiptId))),
		readAddedProducts(userId),
	]);
	return rows.map(({ productType, ...row }) => ({
		...row,
		productKey: storedProductKey(productType, (nameKey) => added.has(nameKey)),
	}));
}

/**
 * Overwrites a saved receipt with an edited copy, in one userId-scoped atomic
 * batch: store, date, total and deposits on the `receipts` row, and every
 * line replaced.
 * Currency and the source-file columns are left as they were — the edit form
 * cannot change either. Two round trips however many lines: the ownership
 * check and the store lookup together, then the batch (`writeAtomically`).
 *
 * Lines are replaced rather than diffed: `receipt_items` has no identity the
 * form could carry (a line's id never leaves the server), and a delete +
 * re-insert inside one batch is indistinguishable from a diff to every
 * reader. Products a line stops pointing at are left behind; they are global
 * rows, not this user's to delete.
 *
 * Every line is saved under the classification the user left it with. A
 * line the edit left as it was lands back on the product it already pointed
 * at, touching no alias — `getReceiptForUser` reads the name and
 * classification off that very product, and every id here is derived from
 * exactly those. A changed or added line resolves like a line on review
 * (`lineWrites`): if its classification disagrees with the alias, that is a
 * fix, and it writes this account's own alias.
 *
 * Unchanged lines are recognised by (printed name, product type) against the
 * receipt's current lines rather than trusted from the form, which can't say
 * which lines it changed. Without that, re-saving an old receipt would replay
 * its stale classifications as fresh fixes over newer ones.
 *
 * Of the four taxonomy tables, only `product_types` rows are ever updated: a
 * listed one to match the list, and one this account added to its latest home.
 *
 * `changeElsewhere` names lines, by position, whose classification the user
 * wants on their other receipts with the same item too. Those receipts' items
 * move to the product this line lands on, so the item keeps one price history,
 * and the food flag follows as it does on a scan (`withLearnedClassifications`).
 * What was bought and paid there stays. The move is by product and not by item
 * id, as saving another receipt meanwhile gives its items new ids.
 *
 * Returns how many other receipts changed, or null when there is no such
 * receipt, so the route can 404 a missing or someone-else's id. Throws on an
 * unpersistable date, before anything is written.
 */
export async function updateReceiptForUser(
	userId: string,
	id: string,
	edited: ExtractedReceipt,
	changeElsewhere: number[] = [],
): Promise<{ otherReceipts: number } | null> {
	const [[row], store, currentLines, aliasRows, elsewhere, added] =
		await Promise.all([
			db
				.select({ id: receipts.id })
				.from(receipts)
				.where(and(eq(receipts.id, id), eq(receipts.userId, userId)))
				.limit(1),
			resolveStore(edited.store),
			db
				.select({
					productId: products.id,
					rawName: products.rawName,
					productType: STORED_PRODUCT,
				})
				.from(receiptItems)
				.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
				.innerJoin(products, eq(receiptItems.productId, products.id))
				.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
				.where(and(eq(receipts.id, id), eq(receipts.userId, userId))),
			readLearnedAliases(userId, lineNames(edited.receipt.items)),
			changeElsewhere.length > 0 ? listItemsElsewhere(userId, id) : [],
			readAddedProducts(userId),
		]);
	if (!row) return null;

	const transactionDate = persistableTransactionDate(
		edited.receipt.transactionDate,
	);

	// The receipt's id only if it is still this user's, re-checked inside the
	// batch: the check above is a round trip earlier, and `receipt_items` has no
	// user column of its own, so this is what keeps the batch's item writes
	// scoped by `userId`. A receipt deleted in between resolves to null here,
	// which the items' `NOT NULL` turns into a failed — rolled back — batch.
	// That takes at least one line, which `isWritableReceiptEdit` requires of
	// every edit before it gets here.
	const ownedReceiptId = sql`(select ${receipts.id} from ${receipts} where ${receipts.id} = ${id} and ${receipts.userId} = ${userId})`;

	const isAdded = (nameKey: string) => added.has(nameKey);
	// An item under an old product is compared as that, even if the account has
	// since added one with its name somewhere else. Else correcting a printed name
	// would file it under the added one, and take that one's other items along to
	// its place. In the same place the two are one product.
	const current = currentLines.map((line) => ({
		...line,
		key: storedProductKey(
			line.productType,
			(nameKey) =>
				added.get(nameKey)?.subcategoryId === line.productType.subcategoryId,
		),
	}));
	const save: Save = {
		receiptId: ownedReceiptId,
		userId,
		added,
		currentKeys: new Set(current.map((line) => line.key)),
		targets: aliasTargets(learnedAliasesFor(aliasRows, store.id), isAdded),
		filings: [],
		after: [],
	};

	const writes: WriteStatement[] = [];
	// By name: other receipts can take one answer per item, so the last of two
	// lines asked for decides.
	const moved = new Map<string, AliasTarget & { pantryRelevant: boolean }>();
	for (const [index, item] of edited.receipt.items.entries()) {
		const filing = fileItem(item, userId, save.currentKeys);
		const { key } = filing;
		const subcategoryId = subcategoryIdFor(item.category, item.subcategory);
		const unchanged = current.find(
			(line) =>
				line.rawName === item.rawName &&
				line.key === key &&
				line.productType.subcategoryId === subcategoryId,
		);
		// A line saved before a blank product type fell back to the name sits
		// under the unnamed `${subcategoryId}:` type, and reloads blank. Left as
		// it was, it is still unchanged — it moves to its named product here, but
		// is not replayed through `lineWrites` as a fix the user never made.
		const savedBlank =
			item.productType.trim() === "" &&
			current.some(
				(line) =>
					line.rawName === item.rawName && line.key === `${subcategoryId}:`,
			);
		const normalizedName = normalizeProductName(item.rawName);
		// Asked for by name, so it is a fix even where a second line of the same
		// item makes this one look unchanged.
		const movesOthers =
			changeElsewhere.includes(index) && normalizedName !== "";
		if (movesOthers || !(unchanged || savedBlank)) {
			writes.push(...lineWrites(item, save));
			// Where `lineWrites` just put the line.
			const [target] = save.targets.get(normalizedName) ?? [];
			if (movesOthers && target) {
				moved.set(normalizedName, {
					...target,
					pantryRelevant: filing.pantryRelevant,
				});
			}
			continue;
		}
		if (unchanged) {
			writes.push(insertReceiptItem(ownedReceiptId, unchanged.productId, item));
			continue;
		}
		save.filings.push(filing);
		writes.push(
			insertProductIfMissing(filing.productTypeId, item.rawName),
			insertReceiptItem(
				ownedReceiptId,
				productIdFor(filing.productTypeId, item.rawName),
				item,
			),
		);
	}

	const otherReceiptIds = new Set<string>();
	const moves: WriteStatement[] = [];
	for (const [name, target] of moved) {
		const others = elsewhere.filter(
			(other) =>
				other.productKey !== target.key &&
				normalizeProductName(other.rawName) === name,
		);
		if (others.length === 0) continue;
		for (const { receiptId } of others) otherReceiptIds.add(receiptId);
		moves.push(
			moveItemsElsewhere(
				userId,
				id,
				[...new Set(others.map((other) => other.productId))],
				target,
			),
		);
	}

	await writeAtomically([
		...(store.insert ? [db.insert(stores).values(store.insert)] : []),
		...taxonomyInserts(save.filings),
		db
			.update(receipts)
			.set({
				storeId: store.id,
				transactionDate,
				totalPaidCents: edited.receipt.totalPaidCents,
				depositCents: edited.receipt.depositCents ?? 0,
			})
			.where(and(eq(receipts.id, id), eq(receipts.userId, userId))),
		db.delete(receiptItems).where(eq(receiptItems.receiptId, ownedReceiptId)),
		...writes,
		...moves,
		...save.after,
	]);

	return { otherReceipts: otherReceiptIds.size };
}

/** Points the user's items of some products, on every receipt but one, at another product. */
function moveItemsElsewhere(
	userId: string,
	receiptId: string,
	fromProductIds: string[],
	to: { productId: string | SQL; pantryRelevant: boolean },
): WriteStatement {
	return db
		.update(receiptItems)
		.set({ productId: to.productId, pantryRelevant: to.pantryRelevant })
		.where(
			and(
				inArray(receiptItems.productId, fromProductIds),
				inArray(
					receiptItems.receiptId,
					db
						.select({ id: receipts.id })
						.from(receipts)
						.where(
							and(eq(receipts.userId, userId), ne(receipts.id, receiptId)),
						),
				),
			),
		);
}
