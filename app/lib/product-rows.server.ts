/**
 * The rows a product is saved as: which `product_types` row an item is filed
 * under (`product-filing.ts` says what the three kinds are), and the writes
 * that put it there.
 *
 * Needs nothing but the database, as `npm run db:migrate` uses it too and has
 * to run without the app's own settings.
 */

import { randomUUID } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import type { ExtractedReceipt } from "~/lib/openai.server";
import {
	addedProductKey,
	type FiledItem,
	homeIdOf,
} from "~/lib/product-filing";
import { type ListedProduct, listedProductNamed } from "~/lib/product-list";
import { productTypeToSave } from "~/lib/product-type-match";
import {
	type CategoryId,
	canonicalizeSubcategory,
	isNotFood,
	oldProductTypeIdFor,
	subcategoryIdFor,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import type { WriteStatement } from "~/lib/write-atomically.server";
import { db, schema } from "../../db";

const { categories, subcategories, productTypes } = schema;

type ReceiptLine = ExtractedReceipt["receipt"]["items"][number];

/** The product an item is saved under, and the rows that have to exist for it. */
export type Filing = {
	/** What `product-filing.ts` calls it, to compare it by. */
	key: string;
	/** Its `product_types` id. A subquery for an added one, whose id is the database's to know. */
	productTypeId: string | SQL;
	/** Whether one account alone has it. */
	isAdded: boolean;
	/** Whether it counts as food: the list's word for a listed product, or else the item's own. */
	pantryRelevant: boolean;
	/** None for an old one, which is only ever used while it is there. */
	rows: {
		category: typeof categories.$inferInsert;
		subcategory: typeof subcategories.$inferInsert;
		productType: typeof productTypes.$inferInsert;
	} | null;
};

/** The category and subcategory rows for a subcategory, by its id. */
function placeRows(categoryId: CategoryId, name: string, id: string) {
	return {
		category: { id: categoryId, name: categoryId },
		subcategory: { id, name, categoryId },
	};
}

/** How an item that is a listed product is saved: as the list has it, whatever the item says. */
export function fileListed(product: ListedProduct): Filing {
	const { id, name, category, subcategory } = product;
	const subcategoryId = homeIdOf(product);
	return {
		key: id,
		productTypeId: id,
		isAdded: false,
		pantryRelevant: !isNotFood(product),
		rows: {
			...placeRows(category, subcategory, subcategoryId),
			productType: { id, name, subcategoryId },
		},
	};
}

/**
 * Decides which product an item is saved under, from its category, subcategory
 * and product name:
 *
 * - an old one, but only one the item is already filed under or learned as
 *   (`oldKeys`), and only while no listed product has that name and place:
 *   nothing new goes there;
 * - or one on the list, whatever subcategory came with the name: it has one home;
 * - or else one of the account's own, which it adds if it isn't there yet.
 *
 * The subcategory list is closed, so a name that isn't on its category's list
 * throws. `isWritableReceiptEdit` refuses such a payload before this runs, so
 * reaching the throw is a bug, not a user error. It is checked here once more
 * as a draft is stored as JSON and replayed later.
 *
 * A blank product name — a hand-added item left without one, or a scanned one
 * the user cleared — means the item's own name.
 */
export function fileItem(
	item: FiledItem & Partial<Pick<ReceiptLine, "pantryRelevant">>,
	userId: string,
	oldKeys: ReadonlySet<string> = new Set(),
): Filing {
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	if (subcategory === null) {
		throw new Error(
			`"${item.subcategory}" is not a ${item.category} subcategory.`,
		);
	}
	const subcategoryId = subcategoryIdFor(item.category, subcategory);
	const pantryRelevant =
		item.pantryRelevant !== false &&
		!isNotFood({ category: item.category, subcategory });

	const name = productTypeToSave(item);
	const listed = listedProductNamed(name);
	const isInItsHome = listed && homeIdOf(listed) === subcategoryId;
	const oldKey = oldProductTypeIdFor(subcategoryId, name);
	if (!isInItsHome && oldKeys.has(oldKey)) {
		return {
			key: oldKey,
			productTypeId: oldKey,
			isAdded: false,
			pantryRelevant,
			rows: null,
		};
	}
	if (listed) return fileListed(listed);

	const nameKey = subcategoryKey(name);
	return {
		key: addedProductKey(nameKey),
		productTypeId: sql`(select ${productTypes.id} from ${productTypes} where ${productTypes.userId} = ${userId} and ${productTypes.nameKey} = ${nameKey})`,
		isAdded: true,
		pantryRelevant,
		rows: {
			...placeRows(item.category, subcategory, subcategoryId),
			productType: { id: randomUUID(), name, subcategoryId, userId, nameKey },
		},
	};
}

/** `rows` with each id kept once, at its first occurrence. */
function firstById<T extends { id: string }>(rows: T[]): T[] {
	const byId = new Map<string, T>();
	for (const row of rows) {
		if (!byId.has(row.id)) byId.set(row.id, row);
	}
	return [...byId.values()];
}

/**
 * Creates whichever of the rows items are filed under are missing, parents
 * first, and brings the ones that are there in line: a listed product takes the
 * list's name and home, and an added one moves to where its account now files
 * it. Categories and subcategories are only ever created, as what a page shows
 * for them isn't read from the row.
 */
export function taxonomyInserts(filings: Filing[]): WriteStatement[] {
	const rows = filings.flatMap((filing) => (filing.rows ? [filing.rows] : []));
	if (rows.length === 0) return [];
	const statements: WriteStatement[] = [
		db
			.insert(categories)
			.values(firstById(rows.map((row) => row.category)))
			.onConflictDoNothing(),
		db
			.insert(subcategories)
			.values(firstById(rows.map((row) => row.subcategory)))
			.onConflictDoNothing(),
	];
	const listed = firstById(
		rows.map((row) => row.productType).filter((row) => row.userId == null),
	);
	if (listed.length > 0) {
		statements.push(
			db
				.insert(productTypes)
				.values(listed)
				.onConflictDoUpdate({
					target: productTypes.id,
					set: {
						name: sql`excluded.name`,
						subcategoryId: sql`excluded.subcategory_id`,
					},
					setWhere: sql`${productTypes.name} <> excluded.name or ${productTypes.subcategoryId} <> excluded.subcategory_id`,
				}),
		);
	}
	// In the receipt's order, so of two items filed as one product in two places
	// the last decides, as it would on two receipts.
	const added = rows
		.map((row) => row.productType)
		.filter((row) => row.userId != null);
	if (added.length > 0) {
		statements.push(
			db
				.insert(productTypes)
				.values(added)
				.onConflictDoUpdate({
					target: [productTypes.userId, productTypes.nameKey],
					targetWhere: sql`user_id is not null`,
					set: { subcategoryId: sql`excluded.subcategory_id` },
				}),
		);
	}
	return statements;
}
