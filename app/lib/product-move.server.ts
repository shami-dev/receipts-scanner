/**
 * Moving what was saved before there was a product list onto it.
 *
 * `db/schema.ts` tells the three kinds of product apart. An old one goes to a
 * listed product, or becomes a product of its own for each account that has it.
 * That takes three steps, and only the last writes (`product-move-write.server.ts`):
 * a list of where each would go, for a person to check; a plan, worked out from
 * that list and from what is saved at that moment; and the writes, which are
 * the plan's and nothing else.
 *
 * None of these queries is scoped by `userId`, on purpose. Old products are
 * shared by every account, so one can only go once everybody's items have left
 * it. It is therefore a command the owner runs
 * (`scripts/move-to-product-list.ts`) and nothing in the app calls it. Each
 * account's items still only ever go to a listed product or to that same
 * account's own.
 *
 * The demo is left alone: `npm run demo:seed` replaces all it has with receipts
 * that use the list, so that has to have run first.
 */

import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { DEMO_USER } from "~/lib/demo.server";
import { describeCount } from "~/lib/format";
import {
	homeIdOf,
	isOldProductId,
	type StoredProduct,
} from "~/lib/product-filing";
import {
	type ListedProduct,
	listedProduct,
	listedProductNamed,
} from "~/lib/product-list";
import {
	type Destination,
	isOpenSubcategory,
	type Suggestion,
	suggestDestination,
} from "~/lib/product-move-guess";
import {
	describePlace,
	type ListedMove,
	type MoveFile,
	type OldProductRef,
} from "~/lib/product-move-list";
import type { MoveRecord } from "~/lib/product-move-write.server";
import { type Filing, fileItem, fileListed } from "~/lib/product-rows.server";
import { productTypeToSave } from "~/lib/product-type-match";
import {
	ALL_SUBCATEGORIES,
	CATEGORY_DISPLAY_NAMES,
	canonicalizeSubcategory,
	isNotFood,
	isValidCategoryId,
	NOT_FOOD_SUBCATEGORY,
	oldProductTypeIdFor,
	type Subcategory,
	subcategoryById,
	subcategoryIdFor,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import { pickOf, type ScanPick } from "~/lib/scan-pick";
import { db, schema } from "../../db";

const {
	categories,
	pendingReceipts,
	productAliases,
	productTypes,
	products,
	receiptItems,
	receipts,
	subcategories,
	user,
} = schema;

/* ---------- Reading ---------- */

type ProductRow = typeof products.$inferSelect;
type AliasRow = typeof productAliases.$inferSelect;

interface SavedItem {
	id: string;
	productId: string;
	/** Null for an item whose receipt is gone, which no page shows. */
	userId: string | null;
	isFood: boolean;
	totalPriceCents: number;
}

interface Review {
	id: string;
	userId: string;
	/** As stored, so that an undo puts back the very same text. */
	extracted: string;
	draft: string | null;
}

interface CategoryTotal {
	categoryId: string;
	totalCents: number;
	foodCents: number;
}

/** Everything a move is worked out from, all read at one moment. */
interface Saved {
	accounts: Set<string>;
	categoryIds: Set<string>;
	subcategories: Map<string, typeof subcategories.$inferSelect>;
	types: Map<string, StoredProduct>;
	/** Every printed name there is, in the order they were saved. */
	products: ProductRow[];
	/** Only what is under a product that has to move. */
	items: SavedItem[];
	aliases: AliasRow[];
	reviews: Review[];
	/** Of every account but the demo. */
	totals: CategoryTotal[];
}

/** The subcategories nothing can be filed in any more. */
const CLOSED_IDS = ALL_SUBCATEGORIES.map(({ id }) => id).filter(
	(id) => !isOpenSubcategory(id),
);

/**
 * Whether a saved product has to move: an old one, or one an account added in a
 * subcategory that is retired. The second kind comes from a receipt that was
 * scanned before the list and saved after it.
 */
const hasToMove = ({ id, userId, subcategoryId }: StoredProduct): boolean =>
	userId === null ? isOldProductId(id) : !isOpenSubcategory(subcategoryId);

async function readSaved(): Promise<Saved> {
	// `hasToMove`, in SQL.
	const movingTypes = db
		.select({ id: productTypes.id })
		.from(productTypes)
		.where(
			or(
				and(isNull(productTypes.userId), sql`${productTypes.id} like '%:%'`),
				inArray(productTypes.subcategoryId, CLOSED_IDS),
			),
		);
	const movingProducts = db
		.select({ id: products.id })
		.from(products)
		.where(inArray(products.productTypeId, movingTypes));

	const [
		accountRows,
		categoryRows,
		subcategoryRows,
		typeRows,
		productRows,
		itemRows,
		aliasRows,
		reviewRows,
		totalRows,
	] = await db.batch([
		db.select({ id: user.id }).from(user),
		db.select({ id: categories.id }).from(categories),
		db.select().from(subcategories),
		db.select().from(productTypes),
		// In the order `productIdFor` finds them, so that of two rows for one name
		// this lands on the one a save would.
		db
			.select()
			.from(products)
			.orderBy(sql`rowid`),
		db
			.select({
				id: receiptItems.id,
				productId: receiptItems.productId,
				userId: receipts.userId,
				isFood: receiptItems.pantryRelevant,
				totalPriceCents: receiptItems.totalPriceCents,
			})
			.from(receiptItems)
			.leftJoin(receipts, eq(receiptItems.receiptId, receipts.id))
			.where(inArray(receiptItems.productId, movingProducts)),
		db
			.select()
			.from(productAliases)
			.where(inArray(productAliases.productId, movingProducts)),
		db
			.select({
				id: pendingReceipts.id,
				userId: pendingReceipts.userId,
				extracted: sql<string>`${pendingReceipts.extracted}`,
				draft: sql<string | null>`${pendingReceipts.draft}`,
			})
			.from(pendingReceipts)
			.where(
				and(
					ne(pendingReceipts.userId, DEMO_USER.id),
					// Not one that ended a moment ago (`isOpenReview`, whose module
					// needs settings this command runs without).
					sql`json_extract(${pendingReceipts.draft}, '$.ended.at') is null`,
				),
			),
		db
			.select({
				categoryId: subcategories.categoryId,
				totalCents: sql<number>`sum(${receiptItems.totalPriceCents})`,
				foodCents: sql<number>`sum(case when ${receiptItems.pantryRelevant} then ${receiptItems.totalPriceCents} else 0 end)`,
			})
			.from(receiptItems)
			.innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
			.innerJoin(products, eq(receiptItems.productId, products.id))
			.innerJoin(productTypes, eq(products.productTypeId, productTypes.id))
			.innerJoin(
				subcategories,
				eq(productTypes.subcategoryId, subcategories.id),
			)
			.where(ne(receipts.userId, DEMO_USER.id))
			.groupBy(subcategories.categoryId),
	]);

	return {
		accounts: new Set(accountRows.map(({ id }) => id)),
		categoryIds: new Set(categoryRows.map(({ id }) => id)),
		subcategories: new Map(subcategoryRows.map((row) => [row.id, row])),
		types: new Map(typeRows.map((row) => [row.id, row])),
		products: productRows,
		items: itemRows,
		aliases: aliasRows,
		reviews: reviewRows,
		totals: totalRows,
	};
}

/** Throws while something else has to be run first. */
function checkReady({ items, types }: Saved): void {
	const outdated = [...types.values()].some((row) => {
		const listed = row.userId === null ? listedProduct(row.id) : undefined;
		return (
			listed &&
			(listed.name !== row.name || homeIdOf(listed) !== row.subcategoryId)
		);
	});
	if (outdated) {
		throw new Error(
			"The product list has changed since it was last applied. Run npm run db:migrate first.",
		);
	}
	if (items.some(({ userId }) => userId === DEMO_USER.id)) {
		throw new Error(
			"The demo still has receipts from before the product list. Run npm run demo:seed first, which replaces them.",
		);
	}
}

/* ---------- Receipts waiting in To review ---------- */

/** The part of a waiting receipt's item that says what it is. */
interface ReviewItem {
	rawName: string;
	category: Subcategory["category"];
	subcategory: string;
	productType: string;
	pantryRelevant?: unknown;
	scanPick?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isReviewItem = (value: unknown): value is ReviewItem =>
	isRecord(value) &&
	typeof value.rawName === "string" &&
	isValidCategoryId(value.category) &&
	typeof value.subcategory === "string" &&
	typeof value.productType === "string";

/**
 * A waiting receipt's text with each item passed through `change`: as it was
 * read (`receipt.items`), or as someone parked it (`items`, each with its item
 * inside). The rest of it, and the order of its fields, stays as it is, as the
 * review page compares the two.
 */
function mapReviewItems(
	text: string,
	change: (item: ReviewItem) => ReviewItem,
): string {
	const review: unknown = JSON.parse(text);
	if (!isRecord(review)) return text;
	const changed = (item: unknown) => (isReviewItem(item) ? change(item) : item);
	if (isRecord(review.receipt) && Array.isArray(review.receipt.items)) {
		const items = review.receipt.items.map(changed);
		return JSON.stringify({ ...review, receipt: { ...review.receipt, items } });
	}
	if (Array.isArray(review.items)) {
		const items = review.items.map((entry: unknown) =>
			isRecord(entry) ? { ...entry, item: changed(entry.item) } : entry,
		);
		return JSON.stringify({ ...review, items });
	}
	return text;
}

/** The product a waiting item would be saved as, or null while it is unfinished. */
function nameInReview(
	item: ReviewItem,
): { name: string; subcategoryId: string } | null {
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	const name = productTypeToSave(item);
	return subcategory === null || subcategoryKey(name) === ""
		? null
		: { name, subcategoryId: subcategoryIdFor(item.category, subcategory) };
}

/* ---------- What there is to move ---------- */

/**
 * One old product: a name in a subcategory, and everything filed under it. The
 * same name an account added in a retired subcategory is part of it, as the app
 * takes the two for one product (`product-filing.ts`).
 */
interface OldProduct {
	id: string;
	name: string;
	/** Set when it was saved without a name, and goes by its printed one. */
	printed?: string;
	subcategoryId: string;
	types: StoredProduct[];
	products: ProductRow[];
	items: SavedItem[];
	aliases: AliasRow[];
	/** The receipts in To review that have it. */
	reviewIds: Set<string>;
	/** Names printed for it on those receipts. */
	reviewNames: string[];
}

const groupBy = <T, K>(rows: T[], keyOf: (row: T) => K): Map<K, T[]> => {
	const groups = new Map<K, T[]>();
	for (const row of rows) {
		const key = keyOf(row);
		const group = groups.get(key);
		if (group) group.push(row);
		else groups.set(key, [row]);
	}
	return groups;
};

/** What an account has added in a place it can stay, by its name key. */
type AddedByAccount = Map<string, Map<string, StoredProduct>>;

function readAdded(saved: Saved): AddedByAccount {
	const added: AddedByAccount = new Map();
	for (const row of saved.types.values()) {
		if (row.userId === null) continue;
		const own = added.get(row.userId) ?? new Map<string, StoredProduct>();
		added.set(row.userId, own);
		own.set(row.nameKey ?? subcategoryKey(row.name), row);
	}
	return added;
}

/**
 * The product of its own an account already has by this name, which wins over
 * anything the list says about an old one of that name: it is what the account
 * said itself. Not for a listed name, which always means the listed product.
 */
function ownProductNamed(
	added: AddedByAccount,
	userId: string,
	name: string,
): StoredProduct | undefined {
	if (listedProductNamed(name)) return undefined;
	const own = added.get(userId)?.get(subcategoryKey(name));
	return own && isOpenSubcategory(own.subcategoryId) ? own : undefined;
}

function groupOldProducts(saved: Saved, added: AddedByAccount): OldProduct[] {
	const productsByType = groupBy(saved.products, (row) => row.productTypeId);
	const itemsByProduct = groupBy(saved.items, (item) => item.productId);
	const aliasesByProduct = groupBy(saved.aliases, (row) => row.productId);

	const found = new Map<string, OldProduct>();
	const oldProduct = (
		id: string,
		name: string,
		subcategoryId: string,
	): OldProduct => {
		const existing = found.get(id);
		if (existing) return existing;
		const created: OldProduct = {
			id,
			name,
			subcategoryId,
			types: [],
			products: [],
			items: [],
			aliases: [],
			reviewIds: new Set(),
			reviewNames: [],
		};
		found.set(id, created);
		return created;
	};
	const addProducts = (old: OldProduct, rows: ProductRow[]) => {
		for (const row of rows) {
			old.products.push(row);
			old.items.push(...(itemsByProduct.get(row.id) ?? []));
			old.aliases.push(...(aliasesByProduct.get(row.id) ?? []));
		}
	};

	// The shared ones first, as an account's spelling of a name is its own.
	const moving = [...saved.types.values()]
		.filter(hasToMove)
		.sort((a, b) => Number(a.userId !== null) - Number(b.userId !== null));
	for (const row of moving) {
		const rows = productsByType.get(row.id) ?? [];
		if (subcategoryKey(row.name) !== "") {
			const old = oldProduct(
				oldProductTypeIdFor(row.subcategoryId, row.name),
				row.name,
				row.subcategoryId,
			);
			old.types.push(row);
			addProducts(old, rows);
			continue;
		}
		// Saved without a name: each printed name under it is its own product.
		for (const [rawName, sameName] of groupBy(rows, ({ rawName }) => rawName)) {
			const old = oldProduct(
				JSON.stringify([row.id, rawName]),
				rawName.trim() || "?",
				row.subcategoryId,
			);
			old.printed = rawName;
			old.types.push(row);
			addProducts(old, sameName);
		}
		if (rows.length === 0) {
			oldProduct(row.id, row.id, row.subcategoryId).types.push(row);
		}
	}

	addFromReviews(saved, added, found, oldProduct);
	return [...found.values()];
}

/**
 * Adds what is only in To review: a name the scan made up that was never saved.
 * Someone goes over those receipts anyway, so a name nobody can be sure of is
 * left for them. One in a retired subcategory can't stay, though.
 */
function addFromReviews(
	{ accounts, reviews }: Saved,
	added: AddedByAccount,
	found: Map<string, OldProduct>,
	oldProduct: (id: string, name: string, subcategoryId: string) => OldProduct,
): void {
	for (const { id: reviewId, userId, extracted, draft } of reviews) {
		if (!accounts.has(userId)) continue;
		const look = (item: ReviewItem): ReviewItem => {
			const named = nameInReview(item);
			if (!named) return item;
			const { name, subcategoryId } = named;
			const id = oldProductTypeIdFor(subcategoryId, name);
			const isOpen = isOpenSubcategory(subcategoryId);
			const listed = listedProductNamed(name);
			if (listed && homeIdOf(listed) === subcategoryId) return item;
			if (isOpen && ownProductNamed(added, userId, name)) return item;
			if (!found.has(id) && isOpen) {
				// Scanned since there is a list, or not named yet: nothing old in it.
				if (item.scanPick !== undefined || item.productType.trim() === "") {
					return item;
				}
				const printedNames = [item.rawName];
				const { certainty } = suggestDestination({
					name,
					subcategoryId,
					printedNames,
				});
				if (certainty !== "sure") return item;
			}
			const old = oldProduct(id, name, subcategoryId);
			old.reviewIds.add(reviewId);
			old.reviewNames.push(item.rawName);
			return item;
		};
		mapReviewItems(extracted, look);
		if (draft !== null) mapReviewItems(draft, look);
	}
}

/** The names printed for it, the most bought first. */
function printedNamesOf(old: OldProduct): string[] {
	const counts = groupBy(old.items, (item) => item.productId);
	const saved = [...old.products]
		.sort(
			(a, b) =>
				(counts.get(b.id)?.length ?? 0) - (counts.get(a.id)?.length ?? 0),
		)
		.map(({ rawName }) => rawName);
	return [...new Set([...saved, ...old.reviewNames])];
}

/**
 * Whether nothing would notice it gone: no item, no account's own learned name
 * and no receipt in To review. A name shared by everyone still counts when it is
 * clear what it means. When it isn't, new scans don't follow it anyway.
 */
const isUnused = (old: OldProduct, { certainty }: Suggestion): boolean =>
	old.items.length === 0 &&
	old.reviewIds.size === 0 &&
	old.types.every(({ userId }) => userId === null) &&
	old.aliases.every(({ userId }) => userId === null) &&
	(old.aliases.length === 0 || certainty !== "sure");

const suggestionFor = (old: OldProduct): Suggestion =>
	suggestDestination({
		name: old.name,
		subcategoryId: old.subcategoryId,
		printedNames: printedNamesOf(old),
	});

/**
 * Stands for who has how many of it, printed how, and what it is called: what
 * its line in the file was decided on. An edited receipt gives its items new
 * ids, so those aren't part of it.
 */
function checkOf(old: OldProduct): string {
	const rawNames = new Map(old.products.map((row) => [row.id, row.rawName]));
	const counts = groupBy(old.items, ({ userId, productId }) =>
		JSON.stringify([userId, rawNames.get(productId)]),
	);
	const uses = [...counts].map(([key, { length }]) => `${key}${length}`).sort();
	return createHash("sha256")
		.update(JSON.stringify([old.name, old.subcategoryId, uses]))
		.digest("hex")
		.slice(0, 12);
}

const refTo = (old: OldProduct): OldProductRef => ({
	id: old.id,
	name: old.name,
	...(old.printed !== undefined && { printed: old.printed }),
	itemCount: old.items.length,
	check: checkOf(old),
});

/** One home for a name that is in several places, as an account can have it in one only. */
function withOneHome(moves: ListedMove[]): ListedMove[] {
	const homes = new Map<string, Subcategory>();
	const repeated = new Set<string>();
	// The most bought come first, so theirs is the one that is kept.
	for (const { suggestion } of moves) {
		if (!("name" in suggestion.to)) continue;
		const key = subcategoryKey(suggestion.to.name);
		if (homes.has(key)) repeated.add(key);
		else homes.set(key, suggestion.to.place);
	}
	return moves.map((move) => {
		const { to } = move.suggestion;
		const key = "name" in to ? subcategoryKey(to.name) : "";
		const place = homes.get(key);
		return "name" in to && place && repeated.has(key)
			? {
					...move,
					suggestion: {
						...move.suggestion,
						to: { ...to, place },
						certainty: "unsure",
					},
				}
			: move;
	});
}

/** Every old product with where it would go, and the ones nothing uses. */
export async function listOldProducts(): Promise<{
	moves: ListedMove[];
	unusedIds: string[];
}> {
	const saved = await readSaved();
	checkReady(saved);
	const old = groupOldProducts(saved, readAdded(saved)).map((product) => {
		const suggestion = suggestionFor(product);
		return { product, suggestion, isUnused: isUnused(product, suggestion) };
	});
	const used = old.filter((each) => !each.isUnused);
	const unused = old.filter((each) => each.isUnused);
	const placeOf = (subcategoryId: string): string => {
		const place = subcategoryById(subcategoryId);
		if (place) return describePlace(place);
		const row = saved.subcategories.get(subcategoryId);
		return row && isValidCategoryId(row.categoryId)
			? `${CATEGORY_DISPLAY_NAMES[row.categoryId]} / ${row.name}`
			: subcategoryId;
	};
	return {
		moves: withOneHome(
			used
				.map(({ product, suggestion }) => ({
					product: refTo(product),
					place: placeOf(product.subcategoryId),
					reviewCount: product.reviewIds.size,
					printedNames: printedNamesOf(product),
					suggestion,
				}))
				.sort(
					(a, b) =>
						b.product.itemCount - a.product.itemCount ||
						a.product.name.localeCompare(b.product.name),
				),
		),
		unusedIds: unused.map(({ product }) => product.id),
	};
}

/* ---------- Planning ---------- */

export interface CategoryChange {
	categoryId: string;
	beforeCents: number;
	afterCents: number;
}

/** Items of one old product that start or stop counting as food. */
export interface FoodChange {
	name: string;
	itemCount: number;
	totalCents: number;
}

/** What a move would change, for a person to read. */
export interface MoveSummary {
	itemCount: number;
	/** Of those, the ones that go to a product their account added itself. */
	ownItemCount: number;
	learnedCount: number;
	/** Shared learned names with no listed product to point at. */
	forgottenCount: number;
	reviewCount: number;
	/** New products of accounts, and how many accounts those are. */
	addedCount: number;
	addedAccountCount: number;
	/** Old products that are gone afterwards. */
	removedCount: number;
	/** Every category whose total changes, over all accounts. */
	categories: CategoryChange[];
	food: {
		beforeCents: number;
		afterCents: number;
		in: FoodChange[];
		out: FoodChange[];
	};
	/** In the file, but not moved: most often no longer what it was made from. */
	leftOut: { name: string; reason: string }[];
	/** In the file, but not old any more: moved already, or deleted. */
	goneCount: number;
	/** Old products that stay because the file doesn't move them. */
	stayingCount: number;
}

export interface MovePlan {
	/** Every change, row by row: what is written, and what undoes it. */
	record: MoveRecord;
	/** The products the rows go to, as a save files them. */
	filings: Filing[];
	/** Receipts in To review that change, and that nobody had parked yet. */
	unparkedIds: string[];
	summary: MoveSummary;
}

/** The product an account's items go to. */
interface Target {
	typeId: string;
	name: string;
	/** The subcategory it is in, once everything has moved. */
	subcategoryId: string;
	listed?: ListedProduct;
	/** What has to be written for it to be there. */
	filing?: Filing;
}

const NOT_FOOD_ID = subcategoryIdFor("OTHER", NOT_FOOD_SUBCATEGORY);

/**
 * Whether an item counts as food once it has moved, as a save would have it. A
 * listed product says so itself. For an account's own it stays what it was,
 * unless the move is into or out of Not Food.
 */
function isFoodIn(target: Target, wasFood: boolean, fromId: string): boolean {
	if (target.listed) return !isNotFood(target.listed);
	const isFood = target.subcategoryId !== NOT_FOOD_ID;
	return isFood === (fromId !== NOT_FOOD_ID) ? wasFood && isFood : isFood;
}

const toRow = ({ id, name, subcategoryId }: StoredProduct): Target => ({
	typeId: id,
	name,
	subcategoryId,
});

/** Finds the rows things go to, and collects the ones that have to be written. */
function createTargets(saved: Saved, added: AddedByAccount) {
	const own = new Map<string, Target>();
	/** What is moved to, by its `product_types` id. */
	const used = new Map<string, Target>();
	const productIds = new Set<string>();
	const newProducts: ProductRow[] = [];
	const byNameAndType = new Map<string, string>();
	const nameAndType = (rawName: string, typeId: string) =>
		JSON.stringify([rawName, typeId]);
	for (const { id, rawName, productTypeId } of saved.products) {
		const key = nameAndType(rawName, productTypeId);
		if (!byNameAndType.has(key)) byNameAndType.set(key, id);
	}

	/** The account's own product by this name: the one it has, or a new one. */
	const toOwn = (userId: string, name: string, place: Subcategory): Target => {
		const nameKey = subcategoryKey(name);
		const existing = added.get(userId)?.get(nameKey);
		if (existing && isOpenSubcategory(existing.subcategoryId)) {
			return toRow(existing);
		}
		const key = JSON.stringify([userId, nameKey]);
		const known = own.get(key);
		if (known) return known;
		const filing = fileItem(
			{
				rawName: name,
				productType: name,
				category: place.category,
				subcategory: place.name,
			},
			userId,
		);
		if (!filing.rows || !filing.isAdded) {
			throw new Error(`${name} is on the product list. Write only its name.`);
		}
		const target: Target = {
			typeId: existing?.id ?? filing.rows.productType.id,
			name: existing?.name ?? name,
			subcategoryId: place.id,
			filing,
		};
		own.set(key, target);
		return target;
	};

	const use = (target: Target) => used.set(target.typeId, target);

	return {
		used,
		use,
		productIds,
		newProducts,

		/**
		 * Where an account's items of an old product go, or its learned names.
		 * Shared names (`userId` null) only go to a listed product, so for them
		 * there may be nowhere.
		 */
		find(
			userId: string | null,
			old: OldProduct,
			to: Destination,
		): Target | null {
			const already =
				userId === null ? undefined : ownProductNamed(added, userId, old.name);
			if (already) return toRow(already);
			if ("name" in to) {
				return userId === null ? null : toOwn(userId, to.name, to.place);
			}
			const { product } = to;
			return {
				typeId: product.id,
				name: product.name,
				subcategoryId: homeIdOf(product),
				listed: product,
				filing: fileListed(product),
			};
		},

		/** The row for the same printed name under the target, made if it isn't there. */
		product(
			{ id, rawName, productTypeId }: ProductRow,
			target: Target,
		): string {
			use(target);
			const { typeId } = target;
			const key = nameAndType(rawName, typeId);
			const existing = productTypeId === typeId ? id : byNameAndType.get(key);
			const productId = existing ?? randomUUID();
			if (existing === undefined) {
				byNameAndType.set(key, productId);
				newProducts.push({ id: productId, rawName, productTypeId: typeId });
			}
			productIds.add(productId);
			return productId;
		},
	};
}

type Targets = ReturnType<typeof createTargets>;

/** Old products the file moves, sorted from those that aren't as it says any more. */
function matchFile(
	file: MoveFile,
	old: OldProduct[],
	accounts: ReadonlySet<string>,
) {
	const byId = new Map(old.map((product) => [product.id, product]));
	const moving = new Map<OldProduct, Destination>();
	const leftOut: MoveSummary["leftOut"] = [];
	let goneCount = 0;
	for (const { product, to } of file.moves) {
		const found = byId.get(product.id);
		if (!found) {
			goneCount += 1;
		} else if (checkOf(found) !== product.check) {
			const now = found.items.length;
			leftOut.push({
				name: product.name,
				reason:
					now === product.itemCount
						? "its items aren't the same ones"
						: `${describeCount(product.itemCount, "item")} in the file, ${now} now`,
			});
		} else if (
			found.items.some(({ userId }) => !userId || !accounts.has(userId)) ||
			found.aliases.some(({ userId }) => userId && !accounts.has(userId))
		) {
			leftOut.push({
				name: product.name,
				reason: "some of it belongs to no account",
			});
		} else {
			moving.set(found, to);
		}
	}
	leaveOutStuck(moving, leftOut, old);
	return { moving, leftOut, goneCount };
}

/**
 * Leaves out what goes to a name that an account still has in a retired
 * subcategory, when that one isn't in the file. A name has one home in an
 * account, so it would be moved along, and it was left out to stay as it is.
 */
function leaveOutStuck(
	moving: Map<OldProduct, Destination>,
	leftOut: MoveSummary["leftOut"],
	old: OldProduct[],
): void {
	const added = old.flatMap((product) =>
		product.types
			.filter(({ userId }) => userId !== null)
			.map(({ name }) => ({ product, key: subcategoryKey(name) })),
	);
	// Leaving one out can be what holds up another.
	for (let count = -1; count !== moving.size; ) {
		count = moving.size;
		for (const [product, to] of [...moving]) {
			if (!("name" in to)) continue;
			const key = subcategoryKey(to.name);
			const stuck = added.find(
				(each) => each.key === key && !moving.has(each.product),
			);
			if (!stuck) continue;
			moving.delete(product);
			leftOut.push({
				name: product.name,
				reason: `${stuck.product.name} has to move too, as an account has one place for a name`,
			});
		}
	}
}

interface MovedItem {
	item: SavedItem;
	/** The subcategories it is moved from and to. */
	fromId: string;
	toId: string;
	isFood: boolean;
}

/** Plans the items and learned names of one old product, into `record`. */
function planProduct(
	old: OldProduct,
	to: Destination,
	targets: Targets,
	record: MoveRecord,
): MovedItem[] {
	const rows = new Map(old.products.map((row) => [row.id, row]));
	const moved: MovedItem[] = [];
	const groups = groupBy(old.items, ({ productId, userId, isFood }) =>
		JSON.stringify([productId, userId, isFood]),
	);
	for (const items of groups.values()) {
		const [{ productId, userId, isFood: wasFood }] = items;
		const row = rows.get(productId);
		const target = targets.find(userId, old, to);
		if (!row || !target) continue;
		const toProduct = targets.product(row, target);
		const isFood = isFoodIn(target, wasFood, old.subcategoryId);
		moved.push(
			...items.map((item) => ({
				item,
				fromId: old.subcategoryId,
				toId: target.subcategoryId,
				isFood,
			})),
		);
		if (toProduct === productId && isFood === wasFood) continue;
		record.items.push({
			name: old.name,
			from: productId,
			to: toProduct,
			wasFood,
			isFood,
			ids: items.map(({ id }) => id),
		});
	}

	for (const alias of old.aliases) {
		const row = rows.get(alias.productId);
		if (!row) continue;
		const { id, userId, productId } = alias;
		const target = targets.find(userId, old, to);
		if (!target) {
			record.removedAliases.push(removedAlias(alias));
			continue;
		}
		const toProduct = targets.product(row, target);
		if (toProduct !== productId) {
			const { normalizedName } = alias;
			record.aliases.push({
				id,
				normalizedName,
				from: productId,
				to: toProduct,
			});
		}
	}

	// One an account added in a retired subcategory moves with its name, even if
	// no item is left in it.
	for (const { id, userId } of old.types) {
		const target = userId === null ? null : targets.find(userId, old, to);
		if (target?.typeId === id) targets.use(target);
	}
	return moved;
}

const removedAlias = ({
	id,
	normalizedName,
	storeId,
	productId,
	createdAt,
}: AliasRow): MoveRecord["removedAliases"][number] => ({
	id,
	normalizedName,
	storeId,
	productId,
	createdAt: Math.floor(createdAt.getTime() / 1000),
});

/** Plans the receipts in To review: the old names in them become the new ones. */
function planReviews(
	{ accounts, reviews }: Saved,
	moving: Map<OldProduct, Destination>,
	targets: Targets,
): MoveRecord["reviews"] {
	const byId = new Map([...moving].map(([old, to]) => [old.id, { old, to }]));
	const changes: MoveRecord["reviews"] = [];
	for (const { id, userId, extracted, draft } of reviews) {
		if (!accounts.has(userId)) continue;
		const renamed = (item: ReviewItem): ReviewItem => {
			const named = nameInReview(item);
			const found =
				named && byId.get(oldProductTypeIdFor(named.subcategoryId, named.name));
			if (!found || !found.old.reviewIds.has(id)) return item;
			const target = targets.find(userId, found.old, found.to);
			const home = target && subcategoryById(target.subcategoryId);
			if (!target || !home) return item;
			return {
				...item,
				category: home.category,
				subcategory: home.name,
				productType: target.name,
				pantryRelevant: isFoodIn(
					target,
					item.pantryRelevant !== false,
					found.old.subcategoryId,
				),
				...scanPickFor(item, target),
			};
		};
		for (const [column, before] of [
			["extracted", extracted],
			["draft", draft],
		] as const) {
			if (before === null) continue;
			const after = mapReviewItems(before, renamed);
			// Compared with nothing changed, as the stored text may be spaced
			// differently.
			if (after !== mapReviewItems(before, (item) => item)) {
				changes.push({ id, column, before, after });
			}
		}
	}
	return changes;
}

/**
 * What the scan would say of a waiting item now (`scan-pick.ts`). One scanned
 * before the list has nothing to say it by, so one that isn't on the list is
 * marked as such, and isn't taken for an old name again.
 */
function scanPickFor(
	item: ReviewItem,
	target: Target,
): { scanPick?: ScanPick } {
	if (!target.listed) {
		const { name, subcategoryId } = target;
		return {
			scanPick: { productId: null, suggested: { name, subcategoryId } },
		};
	}
	return item.scanPick === undefined
		? {}
		: { scanPick: pickOf(item.rawName, target.listed) };
}

/** What goes once everything has moved: the old products, and the rows under them. */
function planRemovals(
	leaving: OldProduct[],
	targets: Targets,
	saved: Saved,
): MoveRecord["removed"] {
	const gone = new Map<string, ProductRow>();
	for (const { products: rows } of leaving) {
		for (const row of rows) {
			if (!targets.productIds.has(row.id)) gone.set(row.id, row);
		}
	}
	const byType = groupBy(saved.products, (row) => row.productTypeId);
	const types = new Map(
		leaving.flatMap(({ types }) => types).map((row) => [row.id, row]),
	);
	return {
		products: [...gone.values()],
		// One saved without a name stays while some of its printed names do.
		productTypes: [...types.values()].filter(
			({ id }) =>
				!targets.used.has(id) &&
				(byType.get(id) ?? []).every((row) => gone.has(row.id)),
		),
	};
}

/** The rows a plan adds, for the undo to take away again. */
function planAdded(filings: Filing[], targets: Targets, saved: Saved) {
	const added: MoveRecord["added"] = {
		categories: [],
		subcategories: [],
		productTypes: [],
		products: targets.newProducts,
	};
	const addNew = (
		ids: string[],
		id: string,
		known: { has(id: string): boolean },
	) => {
		if (!known.has(id) && !ids.includes(id)) ids.push(id);
	};
	for (const { rows } of filings) {
		if (!rows) continue;
		addNew(added.categories, rows.category.id, saved.categoryIds);
		addNew(added.subcategories, rows.subcategory.id, saved.subcategories);
	}
	for (const typeId of targets.used.keys()) {
		addNew(added.productTypes, typeId, saved.types);
	}
	return added;
}

function summarizeCategories(
	saved: Saved,
	moved: MovedItem[],
): CategoryChange[] {
	const categoryOf = (subcategoryId: string): string =>
		subcategoryById(subcategoryId)?.category ??
		saved.subcategories.get(subcategoryId)?.categoryId ??
		subcategoryId;
	const changes = new Map<string, number>();
	const add = (categoryId: string, cents: number) =>
		changes.set(categoryId, (changes.get(categoryId) ?? 0) + cents);
	for (const { item, fromId, toId } of moved) {
		add(categoryOf(fromId), -item.totalPriceCents);
		add(categoryOf(toId), item.totalPriceCents);
	}
	const before = new Map(
		saved.totals.map(({ categoryId, totalCents }) => [categoryId, totalCents]),
	);
	return [...changes]
		.filter(([, cents]) => cents !== 0)
		.map(([categoryId, cents]) => {
			const beforeCents = before.get(categoryId) ?? 0;
			return { categoryId, beforeCents, afterCents: beforeCents + cents };
		})
		.sort((a, b) => b.beforeCents - a.beforeCents);
}

function summarizeFood(
	saved: Saved,
	movedByName: [string, MovedItem[]][],
): MoveSummary["food"] {
	const changesTo = (isFood: boolean): FoodChange[] =>
		movedByName.flatMap(([name, moved]) => {
			const items = moved.filter(
				(each) => each.isFood === isFood && each.item.isFood !== isFood,
			);
			return items.length === 0
				? []
				: [{ name, itemCount: items.length, totalCents: centsOf(items) }];
		});
	const sum = (changes: FoodChange[]) =>
		changes.reduce((total, { totalCents }) => total + totalCents, 0);
	const beforeCents = saved.totals.reduce(
		(total, { foodCents }) => total + foodCents,
		0,
	);
	const into = changesTo(true);
	const out = changesTo(false);
	return {
		beforeCents,
		afterCents: beforeCents + sum(into) - sum(out),
		in: into,
		out,
	};
}

const centsOf = (moved: MovedItem[]): number =>
	moved.reduce((total, { item }) => total + item.totalPriceCents, 0);

/**
 * Works out everything a checked file changes, from what is saved now. Writes
 * nothing. What isn't as it was when the file was made is left out, and said.
 */
export async function planMove(file: MoveFile): Promise<MovePlan> {
	const saved = await readSaved();
	checkReady(saved);
	const added = readAdded(saved);
	const old = groupOldProducts(saved, added);
	const { moving, leftOut, goneCount } = matchFile(file, old, saved.accounts);
	const targets = createTargets(saved, added);

	const record: MoveRecord = {
		kind: "product-list-move",
		database: file.database,
		items: [],
		aliases: [],
		removedAliases: [],
		reviews: [],
		places: [],
		removed: { products: [], productTypes: [] },
		added: {
			categories: [],
			subcategories: [],
			productTypes: [],
			products: [],
		},
	};
	const movedByName = [...moving].map(
		([product, to]): [string, MovedItem[]] => [
			product.name,
			planProduct(product, to, targets, record),
		],
	);
	record.reviews = planReviews(saved, moving, targets);

	// Not one that is unused only since: the file doesn't say it goes.
	const unusedIds = new Set(file.unusedIds);
	const unused = old.filter(
		(product) =>
			unusedIds.has(product.id) &&
			!moving.has(product) &&
			isUnused(product, suggestionFor(product)),
	);
	record.removedAliases.push(
		...unused.flatMap(({ aliases }) => aliases.map(removedAlias)),
	);
	record.removed = planRemovals([...moving.keys(), ...unused], targets, saved);

	const filings = [...targets.used.values()].flatMap(({ filing }) =>
		filing ? [filing] : [],
	);
	record.added = planAdded(filings, targets, saved);
	for (const { typeId, name, subcategoryId } of targets.used.values()) {
		const from = saved.types.get(typeId)?.subcategoryId;
		if (from !== undefined && from !== subcategoryId) {
			record.places.push({
				id: typeId,
				name,
				from,
				to: subcategoryId,
				itemIds: itemsUnder(typeId, old),
			});
		}
	}

	const moved = movedByName.flatMap(([, items]) => items);
	const newOwn = filings
		.flatMap(({ rows }) => (rows ? [rows.productType] : []))
		.filter(
			({ id, userId }) => userId && record.added.productTypes.includes(id),
		);
	const staying = old.filter(
		(product) => !moving.has(product) && !unused.includes(product),
	);
	const changedReviews = new Set(record.reviews.map(({ id }) => id));
	return {
		record,
		filings,
		unparkedIds: saved.reviews
			.filter(({ id, draft }) => draft === null && changedReviews.has(id))
			.map(({ id }) => id),
		summary: {
			itemCount: moved.length,
			ownItemCount: countOwn(moving, added),
			learnedCount: record.aliases.length,
			forgottenCount: record.removedAliases.length,
			reviewCount: changedReviews.size,
			addedCount: newOwn.length,
			addedAccountCount: new Set(newOwn.map(({ userId }) => userId)).size,
			removedCount: record.removed.productTypes.length,
			categories: summarizeCategories(saved, moved),
			food: summarizeFood(saved, movedByName),
			leftOut,
			goneCount,
			stayingCount: staying.length,
		},
	};
}

/** The items that were in one of the products before anything moved. */
function itemsUnder(typeId: string, old: OldProduct[]): string[] {
	return old.flatMap(({ types, products: rows, items }) => {
		if (!types.some(({ id }) => id === typeId)) return [];
		const productIds = new Set(
			rows.filter((row) => row.productTypeId === typeId).map(({ id }) => id),
		);
		return items
			.filter(({ productId }) => productIds.has(productId))
			.map(({ id }) => id);
	});
}

/** Items that go to what their account added by that name, and not where the file says. */
function countOwn(
	moving: Map<OldProduct, Destination>,
	added: AddedByAccount,
): number {
	let count = 0;
	for (const [{ name, items }, to] of moving) {
		if ("name" in to && subcategoryKey(to.name) === subcategoryKey(name)) {
			continue;
		}
		count += items.filter(
			({ userId }) => userId && ownProductNamed(added, userId, name),
		).length;
	}
	return count;
}
