/**
 * Cleaning up product types already saved twice, as "Banana" and "Bananas".
 *
 * That is about the ones from before there was a product list (`db/schema.ts`
 * tells the kinds apart). A listed product can be kept in a merge but never
 * merged away, and what an account added is its own and left alone.
 *
 * Product types are shared, so a merge changes the name for every account. It
 * is therefore a command someone runs (`scripts/merge-product-types.ts`) and
 * not a button in the app, it merges only pairs a person marked, and it is
 * planned first: the plan is also the record that undoes it.
 *
 * None of these queries is scoped by `userId`, for the same reason. They read
 * ids, product names and counts, nothing that says who bought what.
 */

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { isOldProductId } from "~/lib/product-filing";
import {
	closeProductType,
	savedProductType,
	tidyProductType,
} from "~/lib/product-type-match";
import type {
	ProductTypeMerge,
	ProductTypeUse,
	SimilarProductTypes,
} from "~/lib/product-type-merge-list";
import {
	CATEGORY_DISPLAY_NAMES,
	isValidCategoryId,
} from "~/lib/receipt-taxonomy";
import { db, schema } from "../../db";

const {
	productAliases,
	productTypes,
	products,
	receiptItems,
	receipts,
	subcategories,
} = schema;

type Statement = Parameters<typeof db.batch>[0][number];

/** Runs every statement or none, in one round trip. */
async function runAtomically(statements: Statement[]): Promise<void> {
	const [first, ...rest] = statements;
	if (first !== undefined) await db.batch([first, ...rest]);
}

/**
 * Pairs of saved names that look like one, within each subcategory. The name on
 * the product list is the one to keep, or else the one with more items, and
 * every other name is paired with a kept one, so no name is both kept and
 * merged away. A product an account added is left out: it is that account's.
 */
export async function findSimilarProductTypes(): Promise<
	SimilarProductTypes[]
> {
	const itemCount = sql<number>`count(distinct ${receiptItems.id})`;
	const rows = await db
		.select({
			id: productTypes.id,
			name: productTypes.name,
			subcategoryId: productTypes.subcategoryId,
			subcategoryName: subcategories.name,
			categoryId: subcategories.categoryId,
			itemCount,
			accountCount: sql<number>`count(distinct ${receipts.userId})`,
		})
		.from(productTypes)
		.innerJoin(subcategories, eq(productTypes.subcategoryId, subcategories.id))
		.leftJoin(products, eq(products.productTypeId, productTypes.id))
		.leftJoin(receiptItems, eq(receiptItems.productId, products.id))
		.leftJoin(receipts, eq(receiptItems.receiptId, receipts.id))
		.where(isNull(productTypes.userId))
		.groupBy(productTypes.id)
		.orderBy(
			asc(productTypes.subcategoryId),
			// Only an old id has a colon in it (`isOldProductId`).
			sql`instr(${productTypes.id}, ':') > 0`,
			sql`${itemCount} desc`,
			asc(productTypes.name),
		);

	const pairs: SimilarProductTypes[] = [];
	const keptBySubcategory = new Map<string, Map<string, ProductTypeUse>>();
	for (const row of rows) {
		const category = isValidCategoryId(row.categoryId)
			? CATEGORY_DISPLAY_NAMES[row.categoryId]
			: row.categoryId;
		const use: ProductTypeUse = {
			id: row.id,
			name: row.name,
			place: `${category} / ${row.subcategoryName}`,
			itemCount: Number(row.itemCount),
			accountCount: Number(row.accountCount),
		};
		const kept = keptBySubcategory.get(row.subcategoryId) ?? new Map();
		keptBySubcategory.set(row.subcategoryId, kept);
		const names = [...kept.keys()];
		// The same name comes first: a listed product and an old one can share it.
		const match = isOldProductId(row.id)
			? (savedProductType(row.name, names) ?? closeProductType(row.name, names))
			: undefined;
		const to = match === undefined ? undefined : kept.get(match);
		if (to) pairs.push({ from: use, to });
		else kept.set(row.name, use);
	}
	return pairs;
}

const mergeRecordSchema = z.object({
	/** Where it ran, so it can't be undone somewhere else. */
	database: z.string().min(1),
	merges: z.array(
		z.object({
			from: z.object({
				id: z.string(),
				name: z.string(),
				subcategoryId: z.string(),
			}),
			to: z.object({ id: z.string(), name: z.string() }),
			/** Every product of the merged type, and what pointed at it. */
			products: z.array(
				z.object({
					id: z.string(),
					rawName: z.string(),
					itemIds: z.array(z.string()),
					aliasIds: z.array(z.string()),
				}),
			),
		}),
	),
});

/** What a merge changes, row by row: enough to put it all back. */
export type MergeRecord = z.infer<typeof mergeRecordSchema>;

/** Reads a saved record back. Throws on a file that isn't one. */
export function parseMergeRecord(text: string): MergeRecord {
	return mergeRecordSchema.parse(JSON.parse(text));
}

/** Throws unless the marked pairs can all be merged in any order. */
function checkMerges(
	merges: ProductTypeMerge[],
	typesById: Map<string, typeof productTypes.$inferSelect>,
) {
	const merged = new Set<string>();
	for (const { fromId, toId, fromName, toName } of merges) {
		const from = typesById.get(fromId);
		const to = typesById.get(toId);
		if (!from || !to)
			throw new Error(
				`${from ? toId : fromId} isn't saved any more. Make a new list.`,
			);
		if (
			tidyProductType(from.name) !== fromName ||
			tidyProductType(to.name) !== toName
		)
			throw new Error(
				`The names and ids of ${fromName} and ${toName} don't match. To keep ` +
					"the other name, only turn the arrow round.",
			);
		if (fromId === toId) throw new Error(`${fromId} is paired with itself.`);
		if (from.subcategoryId !== to.subcategoryId)
			throw new Error(`${fromId} and ${toId} are in different subcategories.`);
		if (from.userId !== null || to.userId !== null)
			throw new Error(
				`${from.userId !== null ? fromName : toName} was added by one account, so it can't be merged.`,
			);
		if (!isOldProductId(fromId))
			throw new Error(
				`${fromName} is on the product list, so it can only be kept.`,
			);
		if (merged.has(fromId))
			throw new Error(`${fromId} is marked to merge twice.`);
		merged.add(fromId);
	}
	const both = merges.find(({ toId }) => merged.has(toId));
	if (both)
		throw new Error(
			`${both.toId} is kept in one marked pair and merged away in another.`,
		);
}

/** Works out what merging the marked pairs would change. Writes nothing. */
export async function planProductTypeMerge(
	merges: ProductTypeMerge[],
	database: string,
): Promise<MergeRecord> {
	const typeIds = [
		...new Set(merges.flatMap(({ fromId, toId }) => [fromId, toId])),
	];
	const fromIds = merges.map(({ fromId }) => fromId);
	const types = await db
		.select()
		.from(productTypes)
		.where(inArray(productTypes.id, typeIds));
	const typesById = new Map(types.map((type) => [type.id, type]));
	checkMerges(merges, typesById);

	const ofTheseTypes = db
		.select({ id: products.id })
		.from(products)
		.where(inArray(products.productTypeId, fromIds));
	const [productRows, itemRows, aliasRows] = await Promise.all([
		db
			.select()
			.from(products)
			.where(inArray(products.productTypeId, fromIds))
			.orderBy(asc(products.id)),
		db
			.select({ id: receiptItems.id, productId: receiptItems.productId })
			.from(receiptItems)
			.where(inArray(receiptItems.productId, ofTheseTypes)),
		db
			.select({ id: productAliases.id, productId: productAliases.productId })
			.from(productAliases)
			.where(inArray(productAliases.productId, ofTheseTypes)),
	]);
	const idsOf = (rows: { id: string; productId: string }[], id: string) =>
		rows.filter((row) => row.productId === id).map((row) => row.id);

	const record: MergeRecord = { database, merges: [] };
	for (const { fromId, toId } of merges) {
		const from = typesById.get(fromId);
		const to = typesById.get(toId);
		if (!from || !to) continue;
		record.merges.push({
			from,
			to: { id: to.id, name: to.name },
			products: productRows
				.filter((product) => product.productTypeId === fromId)
				.map(({ id, rawName }) => ({
					id,
					rawName,
					itemIds: idsOf(itemRows, id),
					aliasIds: idsOf(aliasRows, id),
				})),
		});
	}
	return record;
}

/**
 * The writes that file everything of one product type under another. They work
 * from what is in the database when they run, not from the plan, so a receipt
 * saved a moment earlier comes along too instead of blocking the merge. Undo
 * leaves that receipt under the kept name.
 */
function mergeStatements(fromId: string, toId: string): Statement[] {
	const twinOf = (
		productId: typeof receiptItems.productId | typeof productAliases.productId,
	) =>
		sql`(select min(kept.id) from ${products} as kept
			join ${products} as old on old.raw_name = kept.raw_name
			where old.id = ${productId} and kept.product_type_id = ${toId})`;
	const withTwin = sql`(select old.id from ${products} as old
		where old.product_type_id = ${fromId} and exists (
			select 1 from ${products} as kept
			where kept.raw_name = old.raw_name and kept.product_type_id = ${toId}))`;
	return [
		db
			.update(receiptItems)
			.set({ productId: twinOf(receiptItems.productId) })
			.where(sql`${receiptItems.productId} in ${withTwin}`),
		db
			.update(productAliases)
			.set({ productId: twinOf(productAliases.productId) })
			.where(sql`${productAliases.productId} in ${withTwin}`),
		db.delete(products).where(sql`${products.id} in ${withTwin}`),
		db
			.update(products)
			.set({ productTypeId: toId })
			.where(eq(products.productTypeId, fromId)),
		db.delete(productTypes).where(eq(productTypes.id, fromId)),
	];
}

/** Merges what `planProductTypeMerge` planned: all of it, or none. */
export async function applyProductTypeMerge(
	record: MergeRecord,
): Promise<void> {
	await runAtomically(
		record.merges.flatMap(({ from, to }) => mergeStatements(from.id, to.id)),
	);
}

/** How a merged name came back: its items now, beside those it had before. */
export interface UndoneMerge {
	from: string;
	to: string;
	itemsBefore: number;
	itemsNow: number;
}

/** One bound value however long the list, as SQLite caps how many there are. */
const among = (ids: string[]) =>
	sql`(select value from json_each(${JSON.stringify(ids)}))`;

/**
 * Puts a merge back, the last pair first. Only rows still filed where the merge
 * left them move, so an item given another product type since keeps that one.
 * Editing a receipt saves its items anew, so those can stay behind too; the
 * counts returned show it. Doing it twice changes nothing.
 */
export async function undoProductTypeMerge(
	record: MergeRecord,
): Promise<UndoneMerge[]> {
	const keptIds = [...new Set(record.merges.map(({ to }) => to.id))];
	const saved = await db
		.select({ id: productTypes.id })
		.from(productTypes)
		.where(inArray(productTypes.id, keptIds));
	const gone = record.merges.find(
		({ to }) => !saved.some(({ id }) => id === to.id),
	);
	if (gone)
		throw new Error(
			`${gone.to.name} isn't saved any more. If it was merged too, undo that first.`,
		);

	await runAtomically(
		[...record.merges].reverse().flatMap(({ from, to, products: before }) => [
			db.insert(productTypes).values(from).onConflictDoNothing(),
			...before.flatMap(({ id, rawName, itemIds, aliasIds }) => {
				// Where the merge filed this printed name, if not on this product.
				const underKept = sql`(select kept.id from ${products} as kept
					where kept.product_type_id = ${to.id} and kept.raw_name = ${rawName})`;
				return [
					db
						.insert(products)
						.values({ id, rawName, productTypeId: from.id })
						.onConflictDoNothing(),
					db
						.update(products)
						.set({ productTypeId: from.id })
						.where(and(eq(products.id, id), eq(products.productTypeId, to.id))),
					db
						.update(receiptItems)
						.set({ productId: id })
						.where(
							sql`${receiptItems.id} in ${among(itemIds)} and ${receiptItems.productId} in ${underKept}`,
						),
					db
						.update(productAliases)
						.set({ productId: id })
						.where(
							sql`${productAliases.id} in ${among(aliasIds)} and ${productAliases.productId} in ${underKept}`,
						),
				];
			}),
		]),
	);

	return Promise.all(
		record.merges.map(async ({ from, to, products: before }) => ({
			from: from.name,
			to: to.name,
			itemsBefore: before.reduce((sum, { itemIds }) => sum + itemIds.length, 0),
			itemsNow: await db.$count(
				receiptItems,
				inArray(
					receiptItems.productId,
					db
						.select({ id: products.id })
						.from(products)
						.where(eq(products.productTypeId, from.id)),
				),
			),
		})),
	);
}
