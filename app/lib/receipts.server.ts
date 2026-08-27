import { randomUUID } from "node:crypto";
import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { toNetLine } from "~/lib/receipt-net-price";
import { db, schema } from "../../db";

const {
	stores,
	categories,
	subcategories,
	productTypes,
	products,
	receipts,
	receiptItems,
} = schema;

export async function getTotalsForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<{ totalSpentCents: number; receiptCount: number }> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const [row] = await db
		.select({
			totalSpentCents: sql<number>`coalesce(sum(${receipts.totalPaidCents}), 0)`,
			receiptCount: sql<number>`count(*)`,
		})
		.from(receipts)
		.where(and(...conditions));

	return {
		totalSpentCents: Number(row?.totalSpentCents ?? 0),
		receiptCount: Number(row?.receiptCount ?? 0),
	};
}

export async function getTotalsForUser(userId: string): Promise<{
	totalSpentCents: number;
	receiptCount: number;
}> {
	return getTotalsForUserInRange(userId);
}

export type SpendingByCategoryRow = {
	categoryId: string;
	categoryName: string;
	totalCents: number;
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
	}));
}

export type SpendingBySubcategoryRow = {
	categoryId: string;
	categoryName: string;
	subcategoryId: string;
	subcategoryName: string;
	totalCents: number;
};

export async function getSpendingsBySubcategoryForUserInRange(
	userId: string,
	from?: Date,
	to?: Date,
): Promise<SpendingBySubcategoryRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

	const rows = await db
		.select({
			categoryId: categories.id,
			categoryName: categories.name,
			subcategoryId: subcategories.id,
			subcategoryName: subcategories.name,
			totalCents: sql<number>`coalesce(sum(${receiptItems.totalPriceCents}), 0)`,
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
): Promise<SpendingByProductRow[]> {
	const conditions = [eq(receipts.userId, userId)];
	if (from !== undefined) conditions.push(gte(receipts.transactionDate, from));
	if (to !== undefined) conditions.push(lte(receipts.transactionDate, to));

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
		.where(and(...conditions))
		.groupBy(products.id, products.rawName);

	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		totalCents: Number(row.totalCents ?? 0),
		purchaseCount: Number(row.purchaseCount ?? 0),
	}));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function normalizeIdPart(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, "-");
}

async function findOrCreateStore(
	tx: Tx,
	store: ExtractedReceipt["store"],
): Promise<string> {
	const { name, address } = store;

	const where =
		address === null
			? and(eq(stores.name, name), isNull(stores.address))
			: and(eq(stores.name, name), eq(stores.address, address));

	const existing = await tx.select().from(stores).where(where).limit(1);

	if (existing.length > 0) {
		return existing[0].id;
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

async function findOrCreateSubcategory(
	tx: Tx,
	categoryId: string,
	name: string,
): Promise<string> {
	const existing = await tx
		.select()
		.from(subcategories)
		.where(
			and(
				eq(subcategories.categoryId, categoryId),
				eq(subcategories.name, name),
			),
		)
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const id = `${categoryId}:${normalizeIdPart(name)}`;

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

async function findOrCreateProductType(
	tx: Tx,
	subcategoryId: string,
	name: string,
): Promise<string> {
	const existing = await tx
		.select()
		.from(productTypes)
		.where(
			and(
				eq(productTypes.subcategoryId, subcategoryId),
				eq(productTypes.name, name),
			),
		)
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const id = `${subcategoryId}:${normalizeIdPart(name)}`;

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
): Promise<string> {
	const existing = await tx
		.select()
		.from(products)
		.where(
			and(
				eq(products.productTypeId, productTypeId),
				eq(products.rawName, rawName),
			),
		)
		.limit(1);

	if (existing.length > 0) return existing[0].id;

	const [inserted] = await tx
		.insert(products)
		.values({
			id: randomUUID(),
			rawName,
			productTypeId,
		})
		.returning();

	return inserted.id;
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

			const transactionDate = new Date(receiptData.receipt.transactionDate);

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
				const categoryId = await findOrCreateCategory(tx, item.category);
				const subcategoryId = await findOrCreateSubcategory(
					tx,
					categoryId,
					item.subcategory,
				);
				const productTypeId = await findOrCreateProductType(
					tx,
					subcategoryId,
					item.productType,
				);
				const productId = await findOrCreateProduct(
					tx,
					productTypeId,
					item.rawName,
				);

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
				});
			}
		});
	}
}
