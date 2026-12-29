/**
 * The writes of a move to the product list, and the way back.
 *
 * Both work from one record that says of every row what it was and what it
 * became (`planMove` in `product-move.server.ts` makes it). A move is one
 * batch, so it lands whole or not at all. An undo is one too, and touches only
 * the rows that are still as the move left them.
 *
 * Nobody has checked whether the database enforces foreign keys. So the order
 * here is one it would accept, and what it would catch is looked for as well:
 * no row is left pointing at one that is gone.
 *
 * Not scoped by `userId`, for the reason `product-move.server.ts` gives. The
 * rows are named one by one.
 */

import { and, eq, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { type Filing, taxonomyInserts } from "~/lib/product-rows.server";
import {
	type WriteStatement,
	writeAtomically,
} from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const {
	categories,
	pendingReceipts,
	productAliases,
	productTypes,
	products,
	receiptItems,
	subcategories,
	user,
} = schema;

const productSchema = z.object({
	id: z.string(),
	rawName: z.string(),
	productTypeId: z.string(),
});

const moveRecordSchema = z.object({
	kind: z.literal("product-list-move"),
	/** Where it ran, so it can't be undone somewhere else. */
	database: z.string().min(1),
	/** Items, by the `products` row and food flag they had and got. */
	items: z.array(
		z.object({
			/** The old product, to say what couldn't be put back. */
			name: z.string(),
			from: z.string(),
			to: z.string(),
			wasFood: z.boolean(),
			isFood: z.boolean(),
			ids: z.array(z.string()),
		}),
	),
	/** Learned names, by the `products` row they had and got. */
	aliases: z.array(
		z.object({
			id: z.string(),
			normalizedName: z.string(),
			from: z.string(),
			to: z.string(),
		}),
	),
	/** Shared learned names that are gone, whole. */
	removedAliases: z.array(
		z.object({
			id: z.string(),
			normalizedName: z.string(),
			storeId: z.string().nullable(),
			productId: z.string(),
			/** Unix seconds, as the column has it. */
			createdAt: z.number().int(),
		}),
	),
	/** Receipts in To review: the text of the column that changed. */
	reviews: z.array(
		z.object({
			id: z.string(),
			column: z.enum(["extracted", "draft"]),
			before: z.string(),
			after: z.string(),
		}),
	),
	/** Products of an account that got another subcategory. */
	places: z.array(
		z.object({
			id: z.string(),
			name: z.string(),
			from: z.string(),
			to: z.string(),
			/** The items it had, to tell if one was saved under it since. */
			itemIds: z.array(z.string()),
		}),
	),
	/** Rows that are gone, whole. */
	removed: z.object({
		products: z.array(productSchema),
		productTypes: z.array(
			z.object({
				id: z.string(),
				name: z.string(),
				subcategoryId: z.string(),
				userId: z.string().nullable(),
				nameKey: z.string().nullable(),
			}),
		),
	}),
	/** Rows that are new. */
	added: z.object({
		categories: z.array(z.string()),
		subcategories: z.array(z.string()),
		productTypes: z.array(z.string()),
		products: z.array(productSchema),
	}),
});

/** Every change of one move, row by row: enough to put it all back. */
export type MoveRecord = z.infer<typeof moveRecordSchema>;

/** Reads a saved record back. Throws on a file that isn't one. */
export function parseMoveRecord(text: string): MoveRecord {
	try {
		return moveRecordSchema.parse(JSON.parse(text));
	} catch (cause) {
		throw new Error("That isn't an undo file from this command.", { cause });
	}
}

/** Whether a move would change anything at all. */
export const changesNothing = (record: MoveRecord): boolean =>
	[
		record.items,
		record.aliases,
		record.removedAliases,
		record.reviews,
		record.places,
		record.removed.products,
		record.removed.productTypes,
	].every(({ length }) => length === 0);

/* ---------- Statements ---------- */

/**
 * How many rows go in one statement. A remote database has limits on both how
 * many statements a batch has and how large one is, and doesn't say which.
 */
const ROWS_PER_STATEMENT = 500;

function chunksOf<T>(rows: T[], size = ROWS_PER_STATEMENT): T[][] {
	return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
		rows.slice(i * size, (i + 1) * size),
	);
}

/** One bound value however long the list, as SQLite caps how many there are. */
const among = (ids: string[]): SQL =>
	sql`(select value from json_each(${JSON.stringify(ids)}))`;

type ItemGroup = MoveRecord["items"][number];
type MovedAlias = MoveRecord["aliases"][number];

/**
 * Points items at another product. Only the ones that are still where `from`
 * says. The `+` keeps SQLite from looking them up by that, as it would then go
 * through the whole list of ids for each: it finds them by id.
 *
 * `allowed` is which products they can go to: any that is there, unless said
 * otherwise.
 */
const pointItems = (
	groups: ItemGroup[],
	allowed: SQL = sql`(select ${products.id} from ${products})`,
): WriteStatement[] =>
	chunksOf(groups).map((chunk) => {
		const rows = chunk.map(({ from, to, wasFood, isFood, ids }) => [
			from,
			to,
			Number(wasFood),
			Number(isFood),
			ids,
		]);
		return db
			.update(receiptItems)
			.set({
				productId: sql`moved.to_id`,
				pantryRelevant: sql`moved.is_food`,
			})
			.from(
				sql`(select json_extract(entry.value, '$[0]') as from_id, json_extract(entry.value, '$[1]') as to_id, json_extract(entry.value, '$[2]') as was_food, json_extract(entry.value, '$[3]') as is_food, item.value as id from json_each(${JSON.stringify(rows)}) as entry, json_each(entry.value, '$[4]') as item) as moved`,
			)
			.where(
				sql`${receiptItems.id} = moved.id and +${receiptItems.productId} = moved.from_id and ${receiptItems.pantryRelevant} = moved.was_food and moved.to_id in ${allowed}`,
			);
	});

/** The same for learned names. */
const pointAliases = (aliases: MovedAlias[]): WriteStatement[] =>
	chunksOf(aliases).map((chunk) => {
		const rows = chunk.map(({ id, from, to }) => [id, from, to]);
		return db
			.update(productAliases)
			.set({ productId: sql`moved.to_id` })
			.from(
				sql`(select json_extract(value, '$[0]') as id, json_extract(value, '$[1]') as from_id, json_extract(value, '$[2]') as to_id from json_each(${JSON.stringify(rows)})) as moved`,
			)
			.where(
				sql`${productAliases.id} = moved.id and ${productAliases.productId} = moved.from_id and moved.to_id in (select ${products.id} from ${products})`,
			);
	});

/** Rewrites a waiting receipt, unless it was parked anew or saved since. */
const rewriteReview = ({
	id,
	column,
	before,
	after,
}: MoveRecord["reviews"][number]): WriteStatement =>
	db
		.update(pendingReceipts)
		.set({ [column]: sql`${after}` })
		.where(
			and(
				eq(pendingReceipts.id, id),
				sql`${pendingReceipts[column]} = ${before}`,
			),
		);

/** What `stopIf` breaks on purpose, by the name the database reports it under. */
const STOPPED = "categories.name";

/** Fails the batch, and with it everything in it, when the condition holds. */
const stopIf = (condition: SQL): WriteStatement =>
	db.run(
		sql`insert into ${categories} (id, name) select 'stop', null where ${condition}`,
	);

/* ---------- Moving ---------- */

/**
 * Makes the changes of a plan, all of them or none. Fails if someone saved
 * something under an old product since the plan was made, as that row would be
 * left pointing at nothing.
 */
export async function applyMove({
	record,
	filings,
	unparkedIds,
}: {
	record: MoveRecord;
	filings: Filing[];
	/** Receipts in To review that had nothing parked. */
	unparkedIds: string[];
}): Promise<void> {
	const { added, removed } = record;
	const goneProducts = among(removed.products.map(({ id }) => id));
	const goneTypes = among(removed.productTypes.map(({ id }) => id));
	const newTypes = added.productTypes;
	await writeAtomically([
		...taxonomyInserts(filings),
		// Someone may have added a product by the same name, or left.
		stopIf(
			sql`(select count(*) from ${productTypes} left join ${user} on ${user.id} = ${productTypes.userId} where ${productTypes.id} in ${among(newTypes)} and (${productTypes.userId} is null or ${user.id} is not null)) <> ${newTypes.length}`,
		),
		stopIf(
			sql`exists (select 1 from json_each(${JSON.stringify(added.products.map(({ productTypeId }) => productTypeId))}) where value not in (select ${productTypes.id} from ${productTypes}))`,
		),
		// The same for one that only moves: it would be there anew, for no one.
		stopIf(
			sql`(select count(*) from ${productTypes} where ${productTypes.id} in ${among(record.places.map(({ id }) => id))}) <> ${record.places.length}`,
		),
		...chunksOf(added.products).map((rows) => db.insert(products).values(rows)),
		...pointItems(record.items),
		...pointAliases(record.aliases),
		db
			.delete(productAliases)
			.where(
				sql`${productAliases.id} in ${among(record.removedAliases.map(({ id }) => id))} and ${productAliases.productId} in ${goneProducts}`,
			),
		// Parked anew or saved a moment ago, so what it holds isn't what was read.
		...record.reviews.flatMap((review) => [
			rewriteReview(review),
			stopIf(sql`changes() = 0`),
		]),
		// Or parked for the first time, with the old names.
		stopIf(
			sql`exists (select 1 from ${pendingReceipts} where ${pendingReceipts.id} in ${among(unparkedIds)} and ${pendingReceipts.draft} is not null)`,
		),
		stopIf(
			sql`exists (select 1 from ${receiptItems} where ${receiptItems.productId} in ${goneProducts}) or exists (select 1 from ${productAliases} where ${productAliases.productId} in ${goneProducts}) or exists (select 1 from ${products} where ${products.productTypeId} in ${goneTypes} and ${products.id} not in ${goneProducts})`,
		),
		db.delete(products).where(sql`${products.id} in ${goneProducts}`),
		db.delete(productTypes).where(sql`${productTypes.id} in ${goneTypes}`),
	]);
}

/** Whether a move failed because something was saved while it was being made. */
export function wasOvertaken(error: unknown): boolean {
	for (let at = error; at instanceof Error; at = at.cause) {
		if (at.message.includes(STOPPED)) return true;
	}
	return false;
}

/* ---------- Where things stand ---------- */

/** How a move compares with what is saved now. */
export interface Standing {
	/** Whether anything at all is as the move left it. */
	isMoved: boolean;
	/** What isn't as it was before the move. After an undo: what couldn't be put back. */
	notBack: {
		/** By the old product they had. */
		items: { name: string; count: number; of: number }[];
		/** The printed names that were learned. */
		aliases: string[];
		reviewCount: number;
		/** Products that are gone, or are in another subcategory. */
		products: string[];
	};
	/** Products the move added for an account that are still there. */
	stillThere: string[];
}

/** Compares every row of a move with what is saved now. */
export async function readStanding(record: MoveRecord): Promise<Standing> {
	const typeIds = [
		...record.places.map(({ id }) => id),
		...record.added.productTypes,
		...record.removed.productTypes.map(({ id }) => id),
	];
	const [itemRows, aliasRows, typeRows, reviewRows] = await db.batch([
		db
			.select({
				id: receiptItems.id,
				productId: receiptItems.productId,
				isFood: receiptItems.pantryRelevant,
			})
			.from(receiptItems)
			.where(
				sql`${receiptItems.id} in ${among(record.items.flatMap(({ ids }) => ids))}`,
			),
		db
			.select({ id: productAliases.id, productId: productAliases.productId })
			.from(productAliases)
			.where(
				sql`${productAliases.id} in ${among([...record.aliases, ...record.removedAliases].map(({ id }) => id))}`,
			),
		db
			.select()
			.from(productTypes)
			.where(sql`${productTypes.id} in ${among(typeIds)}`),
		db
			.select({
				id: pendingReceipts.id,
				extracted: sql<string>`${pendingReceipts.extracted}`,
				draft: sql<string | null>`${pendingReceipts.draft}`,
			})
			.from(pendingReceipts)
			.where(
				sql`${pendingReceipts.id} in ${among(record.reviews.map(({ id }) => id))}`,
			),
	]);
	const items = new Map(itemRows.map((row) => [row.id, row]));
	const aliases = new Map(aliasRows.map((row) => [row.id, row.productId]));
	const types = new Map(typeRows.map((row) => [row.id, row]));
	const reviews = new Map(reviewRows.map((row) => [row.id, row]));

	let isMoved = false;
	/** Whether a row isn't as it was, noting on the way if it is as the move left it. */
	const isNotBack = (isBefore: boolean, isAfter: boolean): boolean => {
		if (!isBefore && isAfter) isMoved = true;
		return !isBefore;
	};

	const byName = new Map<string, { count: number; of: number }>();
	for (const { name, from, to, wasFood, isFood, ids } of record.items) {
		const notBack = ids.filter((id) => {
			const row = items.get(id);
			return isNotBack(
				row?.productId === from && row.isFood === wasFood,
				row?.productId === to && row.isFood === isFood,
			);
		});
		const known = byName.get(name) ?? { count: 0, of: 0 };
		byName.set(name, {
			count: known.count + notBack.length,
			of: known.of + ids.length,
		});
	}
	const movedAliases = record.aliases.filter(({ id, from, to }) =>
		isNotBack(aliases.get(id) === from, aliases.get(id) === to),
	);
	const removedAliases = record.removedAliases.filter(({ id }) =>
		isNotBack(aliases.has(id), true),
	);
	const changedReviews = record.reviews.filter(
		({ id, column, before, after }) => {
			const text = reviews.get(id)?.[column];
			return isNotBack(text === before, text === after);
		},
	);
	const places = record.places.filter(({ id, from, to }) => {
		const place = types.get(id)?.subcategoryId;
		return isNotBack(place === from, place === to);
	});
	const removedTypes = record.removed.productTypes.filter(({ id }) =>
		isNotBack(types.has(id), true),
	);

	return {
		isMoved,
		notBack: {
			items: [...byName]
				.map(([name, each]) => ({ name, ...each }))
				.filter(({ count }) => count > 0),
			aliases: [...movedAliases, ...removedAliases].map(
				({ normalizedName }) => normalizedName,
			),
			reviewCount: new Set(changedReviews.map(({ id }) => id)).size,
			products: [...places, ...removedTypes].map(({ name }) => name),
		},
		stillThere: record.added.productTypes.flatMap((id) => {
			const row = types.get(id);
			return row?.userId ? [row.name] : [];
		}),
	};
}

/* ---------- Undoing ---------- */

/**
 * Puts a move back, all of it or none. What someone changed since stays as they
 * left it: an item on a receipt edited meanwhile, a name learned anew, a
 * waiting receipt that was parked or saved. `readStanding` says which those
 * are. Doing it twice changes nothing.
 */
export async function undoMove(record: MoveRecord): Promise<void> {
	const { added, removed } = record;
	const newProducts = among(added.products.map(({ id }) => id));
	const movedItemIds = record.items.flatMap(({ ids }) => ids);
	/**
	 * Not the ones of a product that couldn't go back to its place: whether an
	 * item is food goes with where its product is.
	 */
	const inPlace = sql`(select ${products.id} from ${products} where ${products.productTypeId} not in (select ${productTypes.id} from ${productTypes} inner join json_each(${JSON.stringify(record.places.map(({ id, to }) => [id, to]))}) as place on ${productTypes.id} = json_extract(place.value, '$[0]') and ${productTypes.subcategoryId} = json_extract(place.value, '$[1]')))`;
	await writeAtomically([
		...chunksOf(removed.productTypes).map((rows) =>
			db.run(
				sql`insert into ${productTypes} (id, name, subcategory_id, user_id, name_key) select json_extract(value, '$.id'), json_extract(value, '$.name'), json_extract(value, '$.subcategoryId'), json_extract(value, '$.userId'), json_extract(value, '$.nameKey') from json_each(${JSON.stringify(rows)}) where json_extract(value, '$.userId') is null or json_extract(value, '$.userId') in (select ${user.id} from ${user}) on conflict do nothing`,
			),
		),
		...chunksOf(removed.products).map((rows) =>
			db.run(
				sql`insert into ${products} (id, raw_name, product_type_id) select json_extract(value, '$.id'), json_extract(value, '$.rawName'), json_extract(value, '$.productTypeId') from json_each(${JSON.stringify(rows)}) where json_extract(value, '$.productTypeId') in (select ${productTypes.id} from ${productTypes}) on conflict do nothing`,
			),
		),
		// Not if something was saved under it since, as that would move with it.
		...record.places.map(({ id, from, to, itemIds }) =>
			db
				.update(productTypes)
				.set({ subcategoryId: from })
				.where(
					and(
						eq(productTypes.id, id),
						eq(productTypes.subcategoryId, to),
						sql`not exists (select 1 from ${receiptItems} where ${receiptItems.productId} in (select ${products.id} from ${products} where ${products.productTypeId} = ${id}) and ${receiptItems.id} not in ${among([...itemIds, ...movedItemIds])})`,
					),
				),
		),
		...pointItems(
			record.items.map(({ name, from, to, wasFood, isFood, ids }) => ({
				name,
				from: to,
				to: from,
				wasFood: isFood,
				isFood: wasFood,
				ids,
			})),
			inPlace,
		),
		...pointAliases(
			record.aliases.map((alias) => ({
				...alias,
				from: alias.to,
				to: alias.from,
			})),
		),
		...chunksOf(record.removedAliases).map((rows) =>
			db.run(
				sql`insert into ${productAliases} (id, normalized_name, store_id, product_id, created_at) select json_extract(value, '$.id'), json_extract(value, '$.normalizedName'), json_extract(value, '$.storeId'), json_extract(value, '$.productId'), json_extract(value, '$.createdAt') from json_each(${JSON.stringify(rows)}) where json_extract(value, '$.productId') in (select ${products.id} from ${products}) on conflict do nothing`,
			),
		),
		...record.reviews.map(({ before, after, ...review }) =>
			rewriteReview({ ...review, before: after, after: before }),
		),
		// What the move added goes again, unless something uses it by now.
		db
			.delete(products)
			.where(
				sql`${products.id} in ${newProducts} and not exists (select 1 from ${receiptItems} where ${receiptItems.productId} = ${products.id}) and not exists (select 1 from ${productAliases} where ${productAliases.productId} = ${products.id})`,
			),
		db
			.delete(productTypes)
			.where(
				sql`${productTypes.id} in ${among(added.productTypes)} and not exists (select 1 from ${products} where ${products.productTypeId} = ${productTypes.id})`,
			),
		db
			.delete(subcategories)
			.where(
				sql`${subcategories.id} in ${among(added.subcategories)} and not exists (select 1 from ${productTypes} where ${productTypes.subcategoryId} = ${subcategories.id})`,
			),
		db
			.delete(categories)
			.where(
				sql`${categories.id} in ${among(added.categories)} and not exists (select 1 from ${subcategories} where ${subcategories.categoryId} = ${categories.id})`,
			),
	]);
}
