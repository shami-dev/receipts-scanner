import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { homeIdOf } from "~/lib/product-filing";
import { listedProductNamed } from "~/lib/product-list";
import { formatMoveList, parseMoveList } from "~/lib/product-move-list";
import { normalizeProductName } from "~/lib/product-name";
import { createReceiptDraft } from "~/lib/receipt-draft";
import {
	oldProductTypeIdFor,
	subcategoryIdFor,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/**
 * Against a real, temporary database, as in `receipts.server.test.ts`: a move
 * is all about which rows point where. The receipts are made up.
 */
vi.mock("~/lib/cloudinary.server", () => ({
	deleteReceiptFile: async () => undefined,
}));

const directory = mkdtempSync(join(tmpdir(), "product-move-"));
const databaseUrl = `file:${join(directory, "test.db")}`;
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let db: typeof import("../../db")["db"];
let schema: typeof import("../../db")["schema"];
let mover: typeof import("~/lib/product-move.server");
let writer: typeof import("~/lib/product-move-write.server");
let receiptsServer: typeof import("~/lib/receipts.server");
let DEMO_USER: typeof import("~/lib/demo.server")["DEMO_USER"];
let pending: typeof import("~/lib/pending-receipt.server");

const ANA = "user-ana";
const RUI = "user-rui";

type Item = ExtractedReceipt["receipt"]["items"][number];

function item(
	rawName: string,
	productType: string,
	overrides: Partial<Item> = {},
): Item {
	return {
		rawName,
		productType,
		category: "PRODUCE",
		subcategory: "Fresh Fruit",
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 100,
		grossPriceCents: 100,
		discountCents: 0,
		totalPriceCents: 100,
		taxClass: "A",
		taxRatePercent: 6,
		pantryRelevant: true,
		...overrides,
	};
}

const worldFoods = { category: "PANTRY", subcategory: "World Foods" } as const;
const cans = { category: "PANTRY", subcategory: "Cans & Jars" } as const;
const notFood = {
	category: "OTHER",
	subcategory: "Not Food",
	pantryRelevant: false,
} as const;

const SPICES = subcategoryIdFor("PANTRY", "Spices & Herbs");

const newId = () => crypto.randomUUID();

async function addPlace({ category, subcategory }: Item): Promise<string> {
	const id = subcategoryIdFor(category, subcategory);
	await db
		.insert(schema.categories)
		.values({ id: category, name: category })
		.onConflictDoNothing();
	await db
		.insert(schema.subcategories)
		.values({ id, name: subcategory, categoryId: category })
		.onConflictDoNothing();
	return id;
}

/** The `products` row for a printed name under an old product, made if it isn't there. */
async function oldRow(of: Item): Promise<string> {
	const subcategoryId = await addPlace(of);
	const productTypeId = oldProductTypeIdFor(subcategoryId, of.productType);
	await db
		.insert(schema.productTypes)
		.values({ id: productTypeId, name: of.productType, subcategoryId })
		.onConflictDoNothing();
	const existing = (await db.select().from(schema.products)).find(
		(row) => row.rawName === of.rawName && row.productTypeId === productTypeId,
	);
	if (existing) return existing.id;
	const id = newId();
	await db
		.insert(schema.products)
		.values({ id, rawName: of.rawName, productTypeId });
	return id;
}

/** Saves a receipt the way the app did before there was a product list. */
async function save(userId: string, ...items: Item[]): Promise<string> {
	const receiptId = newId();
	await db.insert(schema.receipts).values({
		id: receiptId,
		userId,
		storeId: "store",
		transactionDate: new Date("2026-12-01T12:00:00Z"),
		totalPaidCents: items.reduce((sum, each) => sum + each.totalPriceCents, 0),
		currency: "EUR",
	});
	for (const each of items) {
		await db.insert(schema.receiptItems).values({
			id: newId(),
			receiptId,
			productId: await oldRow(each),
			quantity: 1,
			unitPriceCents: 100,
			totalPriceCents: each.totalPriceCents,
			pantryRelevant: each.pantryRelevant,
		});
	}
	return receiptId;
}

/** Learns a printed name as an old product: for an account, a store or everyone. */
async function learn(
	of: Item,
	{
		userId = null,
		storeId = null,
	}: { userId?: string | null; storeId?: string | null } = {},
): Promise<string> {
	const id = newId();
	await db.insert(schema.productAliases).values({
		id,
		normalizedName: normalizeProductName(of.rawName),
		productId: await oldRow(of),
		userId,
		storeId,
		createdAt: new Date("2026-11-02T03:04:05Z"),
	});
	return id;
}

/** Adds a product of the account's own, as a save does since there is a list. */
async function addOwn(userId: string, of: Item): Promise<string> {
	const id = newId();
	await db.insert(schema.productTypes).values({
		id,
		name: of.productType,
		subcategoryId: await addPlace(of),
		userId,
		nameKey: subcategoryKey(of.productType),
	});
	return id;
}

function extracted(...items: Item[]): ExtractedReceipt {
	return {
		store: { name: "MERCADO TESTE", address: null },
		receipt: {
			transactionDate: "2026-12-02T12:00:00.000Z",
			totalPaidCents: items.length * 100,
			currency: "EUR",
			items,
		},
	};
}

async function wait(
	userId: string,
	items: Item[],
	{ parked }: { parked: boolean },
): Promise<string> {
	const id = await pending.setPendingReceipt({
		userId,
		filename: "receipt.pdf",
		cloudinaryPublicId: newId(),
		contentType: "application/pdf",
		extracted: extracted(...items),
	});
	if (parked) {
		await db
			.update(schema.pendingReceipts)
			.set({ draft: createReceiptDraft(extracted(...items)) })
			.where(eq(schema.pendingReceipts.id, id));
	}
	return id;
}

/** Every row a move could touch, whole, for comparing before and after. */
async function everything() {
	const byId = <T extends { id: string }>(rows: T[]) =>
		rows.sort((a, b) => a.id.localeCompare(b.id));
	return {
		categories: byId(await db.select().from(schema.categories)),
		subcategories: byId(await db.select().from(schema.subcategories)),
		types: byId(await db.select().from(schema.productTypes)),
		products: byId(await db.select().from(schema.products)),
		items: byId(await db.select().from(schema.receiptItems)),
		aliases: byId(await db.select().from(schema.productAliases)),
		receipts: byId(await db.select().from(schema.receipts)),
		// As text: an undo puts back the very same.
		reviews: await db.all(
			sql`select id, extracted, draft from pending_receipts order by id`,
		),
	};
}

/** What is saved, one entry an item: "ana BANANA: Bananas (PRODUCE:fresh-fruit)". */
async function savedAs(): Promise<string[]> {
	const rows = await db
		.select({
			userId: schema.receipts.userId,
			rawName: schema.products.rawName,
			name: schema.productTypes.name,
			subcategoryId: schema.productTypes.subcategoryId,
			owner: schema.productTypes.userId,
			isFood: schema.receiptItems.pantryRelevant,
		})
		.from(schema.receiptItems)
		.innerJoin(
			schema.receipts,
			eq(schema.receiptItems.receiptId, schema.receipts.id),
		)
		.innerJoin(
			schema.products,
			eq(schema.receiptItems.productId, schema.products.id),
		)
		.innerJoin(
			schema.productTypes,
			eq(schema.products.productTypeId, schema.productTypes.id),
		);
	return rows
		.map(
			({ userId, rawName, name, subcategoryId, owner, isFood }) =>
				`${userId.slice(5)} ${rawName}: ${name} (${subcategoryId}${owner ? `, ${owner.slice(5)}'s` : ""}${isFood ? "" : ", not food"})`,
		)
		.sort();
}

/** What each learned name means now: "rui MASC BRA: Product". */
async function learnedAs(): Promise<string[]> {
	const { aliases, products, types } = await everything();
	return aliases
		.map(({ userId, storeId, normalizedName, productId }) => {
			const product = products.find(({ id }) => id === productId);
			const type = types.find(({ id }) => id === product?.productTypeId);
			const who = userId?.slice(5) ?? storeId ?? "everyone";
			return `${who} ${normalizedName}: ${type?.name}`;
		})
		.sort();
}

/** Rows that point at one that is gone, whether or not the database minds. */
async function dangling(): Promise<unknown[]> {
	return db.all(sql`pragma foreign_key_check`);
}

/** The file, as the command writes it, with a person's changes to it. */
async function listFile(correct = (text: string) => text) {
	const { moves, unusedIds } = await mover.listOldProducts();
	return parseMoveList(correct(formatMoveList(moves, unusedIds, databaseUrl)));
}

async function moveAll(correct?: (text: string) => string) {
	const plan = await mover.planMove(await listFile(correct));
	await writer.applyMove(plan);
	return {
		summary: plan.summary,
		// Through text, as the command reads it back from a file.
		record: writer.parseMoveRecord(JSON.stringify(plan.record)),
	};
}

/** Changes what is right of one old product's arrow. */
const sendTo = (name: string, to: string) => (text: string) => {
	const pattern = new RegExp(`^(\\d+\\. +${name} \\(.*\\) +->).*$`, "m");
	expect(text).toMatch(pattern);
	return text.replace(pattern, `$1 ${to}`);
};

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	({ db, schema } = await import("../../db"));
	mover = await import("~/lib/product-move.server");
	writer = await import("~/lib/product-move-write.server");
	receiptsServer = await import("~/lib/receipts.server");
	pending = await import("~/lib/pending-receipt.server");
	({ DEMO_USER } = await import("~/lib/demo.server"));
	await db.insert(schema.user).values([
		{ id: ANA, email: "ana@example.test" },
		{ id: RUI, email: "rui@example.test" },
		{ id: DEMO_USER.id, email: DEMO_USER.email },
	]);
	await db.insert(schema.stores).values({ id: "store", name: "MERCADO TESTE" });
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(async () => {
	await db.delete(schema.receiptItems);
	await db.delete(schema.receiptExtractions);
	await db.delete(schema.receipts);
	await db.delete(schema.pendingReceipts);
	await db.delete(schema.productAliases);
	await db.delete(schema.products);
	await db
		.delete(schema.productTypes)
		.where(sql`user_id is not null or id like '%:%'`);
});

/** A bit of everything, for the tests that look at the whole. */
async function saveALot() {
	const banana = item("BANANA", "Banana");
	const kimchi = item("KIMCHI 300G", "Zorgle", { ...worldFoods });
	const laces = item("ATACADORES", "Shoe laces", notFood);
	await save(ANA, banana, kimchi, laces, item("BANANA", "Bananas"));
	await save(RUI, banana, kimchi, item("PELADO", "Tomatoes", { ...cans }));
	await learn(banana);
	await learn(laces);
	await learn(laces, { storeId: "store" });
	await learn(item("BANANA", "Shoe laces", notFood), { userId: RUI });
	await wait(ANA, [banana, kimchi, item("NOVO", "Quokka jam", cans)], {
		parked: true,
	});
	await wait(RUI, [banana], { parked: false });
	// Nothing uses this one.
	await oldRow(item("GONE", "Gone thing"));
}

describe("moving to the product list", () => {
	it("joins an old name and the listed one, and leaves the printed names", async () => {
		await save(ANA, item("BANANA", "Banana"), item("BANANA BIO", "Bananas"));
		await save(RUI, item("BANANA", "Banana", { subcategory: "Berries" }));
		const { summary } = await moveAll();
		expect(await savedAs()).toEqual([
			"ana BANANA BIO: Bananas (PRODUCE:fresh-fruit)",
			"ana BANANA: Bananas (PRODUCE:fresh-fruit)",
			"rui BANANA: Bananas (PRODUCE:fresh-fruit)",
		]);
		expect(summary).toMatchObject({ itemCount: 3, addedCount: 0 });
		// The same printed name under the same product is one row.
		expect((await everything()).products).toHaveLength(2);
		expect(await dangling()).toEqual([]);
	});

	it("gives each account that has an unlisted one its own, and no one else", async () => {
		await save(ANA, item("ATAC", "Shoe laces", notFood));
		await save(RUI, item("ATAC", "Shoe laces", notFood));
		const before = await everything();
		expect(before.products).toHaveLength(1);

		const { summary } = await moveAll();
		expect(await savedAs()).toEqual([
			"ana ATAC: Shoe laces (OTHER:not-food, ana's, not food)",
			"rui ATAC: Shoe laces (OTHER:not-food, rui's, not food)",
		]);
		expect(summary).toMatchObject({ addedCount: 2, addedAccountCount: 2 });
		const own = (await everything()).types.filter(({ userId }) => userId);
		expect(own.map(({ userId }) => userId).sort()).toEqual([ANA, RUI]);
	});

	it("moves nothing the file no longer has, and does what it says instead", async () => {
		await save(
			ANA,
			item("BANANA", "Banana"),
			item("ATAC", "Shoe laces", notFood),
			item("ZRG", "Zorgle", worldFoods),
		);
		const { summary } = await moveAll((text) =>
			sendTo(
				"Zorgle",
				"Spices & Herbs / Zorgle paste",
			)(sendTo("Shoe laces", "Bin bags")(text)).replace(/^.*Banana .*\n/m, ""),
		);
		expect(await savedAs()).toEqual([
			"ana ATAC: Bin bags (OTHER:not-food, not food)",
			"ana BANANA: Banana (PRODUCE:fresh-fruit)",
			`ana ZRG: Zorgle paste (${SPICES}, ana's)`,
		]);
		expect(summary.stayingCount).toBe(1);
	});

	it("keeps an account's own product over what the file says", async () => {
		const laces = item("ATAC", "Shoe laces", notFood);
		const own = await addOwn(RUI, laces);
		await save(ANA, laces);
		await save(RUI, laces);
		const { summary } = await moveAll(sendTo("Shoe laces", "Bin bags"));
		expect(await savedAs()).toEqual([
			"ana ATAC: Bin bags (OTHER:not-food, not food)",
			"rui ATAC: Shoe laces (OTHER:not-food, rui's, not food)",
		]);
		expect(summary.ownItemCount).toBe(1);
		expect((await everything()).types.map(({ id }) => id)).toContain(own);
	});

	it("gives a product added in a retired subcategory a new place", async () => {
		const own = await addOwn(ANA, item("ZRG", "Zorgle", worldFoods));
		await db
			.insert(schema.products)
			.values({ id: "zrg", rawName: "ZRG", productTypeId: own });
		await save(RUI, item("ZRG", "Zorgle", worldFoods));
		const before = await everything();
		const { record } = await moveAll(
			sendTo("Zorgle", "Spices & Herbs / Zorgle"),
		);
		const { types } = await everything();
		expect(types.find(({ id }) => id === own)).toMatchObject({
			subcategoryId: SPICES,
			userId: ANA,
		});
		expect(await savedAs()).toEqual([`rui ZRG: Zorgle (${SPICES}, rui's)`]);
		await writer.undoMove(record);
		expect(await everything()).toEqual(before);
	});

	it("leaves out what would take one along that isn't in the file", async () => {
		const zorgle = item("ZRG", "Zorgle", worldFoods);
		const own = await addOwn(ANA, zorgle);
		await db
			.insert(schema.products)
			.values({ id: "zrg", rawName: "ZRG", productTypeId: own });
		const receiptId = await save(ANA, item("ATAC", "Shoe laces", notFood));
		await db.insert(schema.receiptItems).values({
			id: newId(),
			receiptId,
			productId: "zrg",
			quantity: 1,
			unitPriceCents: 100,
			totalPriceCents: 100,
		});
		const before = await everything();
		const { summary } = await moveAll((text) =>
			sendTo(
				"Shoe laces",
				"Not Food / Zorgle",
			)(text)
				// Both the entry and what helps to decide about it.
				.replace(/^\d+\. +Zorgle .*\n.*\n/m, ""),
		);
		expect(summary.leftOut).toEqual([
			{
				name: "Shoe laces",
				reason: expect.stringContaining("Zorgle has to move too"),
			},
		]);
		expect(summary.stayingCount).toBe(2);
		expect(await everything()).toEqual(before);

		// With both in the file, both go.
		await moveAll((text) =>
			sendTo(
				"Zorgle",
				"Not Food / Zorgle",
			)(sendTo("Shoe laces", "Not Food / Zorgle")(text)),
		);
		expect(await savedAs()).toEqual([
			"ana ATAC: Zorgle (OTHER:not-food, ana's, not food)",
			"ana ZRG: Zorgle (OTHER:not-food, ana's, not food)",
		]);
	});

	it("moves one saved without a name by what was printed", async () => {
		await save(
			ANA,
			item("BANANAS", ""),
			item("ATACADORES", "", notFood),
			item("***", "", cans),
		);
		await moveAll();
		expect(await savedAs()).toEqual([
			"ana ***: Unnamed (PANTRY:cans-jars, ana's)",
			"ana ATACADORES: ATACADORES (OTHER:not-food, ana's, not food)",
			"ana BANANAS: Bananas (PRODUCE:fresh-fruit)",
		]);
		expect(await dangling()).toEqual([]);
	});

	it("takes the food flag of a listed product, and says what changes", async () => {
		await save(
			ANA,
			item("BANANA", "Bananas", {
				pantryRelevant: false,
				totalPriceCents: 150,
			}),
			item("SACOS", "Bin bags", { totalPriceCents: 200 }),
			item("ATAC", "Shoe laces", notFood),
			item("COLA", "Zorgle", {
				category: "OTHER",
				subcategory: "Other Food",
				pantryRelevant: false,
			}),
		);
		const { summary } = await moveAll();
		expect(summary.food).toEqual({
			beforeCents: 200,
			afterCents: 150,
			in: [{ name: "Bananas", itemCount: 1, totalCents: 150 }],
			out: [{ name: "Bin bags", itemCount: 1, totalCents: 200 }],
		});
		expect(summary.categories).toEqual([
			{ categoryId: "PRODUCE", beforeCents: 350, afterCents: 150 },
			{ categoryId: "OTHER", beforeCents: 200, afterCents: 400 },
		]);
		const isFood = Object.fromEntries(
			(await savedAs()).map((each) => [
				each.split(":")[0],
				!each.includes("not food"),
			]),
		);
		expect(isFood).toEqual({
			"ana BANANA": true,
			"ana SACOS": false,
			"ana ATAC": false,
			"ana COLA": false,
		});
	});

	it("moves learned names, and drops a shared one with nothing listed to mean", async () => {
		const banana = item("BANANA", "Banana");
		const laces = item("ATAC", "Shoe laces", notFood);
		await save(ANA, banana, laces);
		await learn(banana);
		await learn(laces);
		await learn(laces, { storeId: "store" });
		await learn(laces, { userId: ANA });
		// Rui's own word for it wins over everyone's, before and after.
		await learn(item("BANANA", "Shoe laces", notFood), { userId: RUI });
		const { summary } = await moveAll();
		expect(await learnedAs()).toEqual([
			"ana ATAC: Shoe laces",
			"everyone BANANA: Bananas",
			"rui BANANA: Shoe laces",
		]);
		expect(summary).toMatchObject({ learnedCount: 3, forgottenCount: 2 });
		const { aliases, products, types } = await everything();
		for (const { userId, productId } of aliases) {
			const typeId = products.find(({ id }) => id === productId)?.productTypeId;
			const owner = types.find(({ id }) => id === typeId)?.userId ?? null;
			expect([null, userId]).toContain(owner);
		}
	});

	it("removes what nothing uses, unless the file no longer says so", async () => {
		const gone = item("GONE", "Gone thing");
		await learn(gone);
		await save(ANA, item("BANANA", "Banana"));
		const keeping = await mover.planMove(
			await listFile((text) => text.replace(/^Also remove.*$/m, "")),
		);
		expect(keeping.record.removed.productTypes.map(({ name }) => name)).toEqual(
			["Banana"],
		);
		await moveAll();
		const { types, aliases } = await everything();
		expect(types.some(({ name }) => name === "Gone thing")).toBe(false);
		expect(aliases).toEqual([]);
	});

	it("doesn't remove one that only fell out of use since the file was made", async () => {
		const receiptId = await save(ANA, item("BANANA", "Banana"));
		await oldRow(item("GONE", "Gone thing"));
		const file = await listFile();
		await db
			.delete(schema.receiptItems)
			.where(eq(schema.receiptItems.receiptId, receiptId));
		const { record, summary } = await mover.planMove(file);
		expect(summary.leftOut).toEqual([
			{ name: "Banana", reason: "1 item in the file, 0 now" },
		]);
		expect(record.removed.productTypes.map(({ name }) => name)).toEqual([
			"Gone thing",
		]);
		expect(summary.stayingCount).toBe(1);
	});

	it("finds nothing to do the second time", async () => {
		await saveALot();
		const file = await listFile();
		const first = await mover.planMove(file);
		await writer.applyMove(first);
		expect(await dangling()).toEqual([]);

		const after = await everything();
		expect(await mover.listOldProducts()).toEqual({
			moves: [],
			unusedIds: [],
		});
		const again = await mover.planMove(file);
		expect(writer.changesNothing(again.record)).toBe(true);
		expect(again.summary).toMatchObject({
			leftOut: [],
			goneCount: file.moves.length,
		});
		expect(await everything()).toEqual(after);
	});

	it("changes no price, total or date", async () => {
		await saveALot();
		const before = await everything();
		await moveAll();
		const after = await everything();
		expect(after.receipts).toEqual(before.receipts);
		const kept = ({ items }: typeof before) =>
			items.map(({ productId: _, pantryRelevant: __, ...rest }) => rest);
		expect(kept(after)).toEqual(kept(before));
		const printed = ({ items, products }: typeof before) =>
			items.map(
				({ productId }) => products.find(({ id }) => id === productId)?.rawName,
			);
		expect(printed(after)).toEqual(printed(before));
	});

	it("stops while the demo still has old products, or the list isn't in place", async () => {
		await save(DEMO_USER.id, item("BANANA", "Banana"));
		await expect(mover.listOldProducts()).rejects.toThrow("demo:seed");
		await db.delete(schema.receiptItems);
		await db
			.update(schema.productTypes)
			.set({ name: "Bananoids" })
			.where(eq(schema.productTypes.name, "Bananas"));
		await expect(mover.listOldProducts()).rejects.toThrow("db:migrate");
		await db
			.update(schema.productTypes)
			.set({ name: "Bananas" })
			.where(eq(schema.productTypes.name, "Bananoids"));
	});
});

describe("receipts in To review", () => {
	const reviewed = async (id: string, userId: string) => {
		const entry = await pending.getPendingReceipt(id, userId);
		if (!entry) throw new Error("The receipt is gone.");
		const names = (items: Item[]) =>
			items.map(
				({ rawName, category, subcategory, productType, pantryRelevant }) =>
					`${rawName}: ${category} / ${subcategory} / ${productType}${pantryRelevant ? "" : ", not food"}`,
			);
		return {
			extracted: names(entry.extracted.receipt.items),
			draft: entry.draft && names(entry.draft.items.map((each) => each.item)),
		};
	};

	it("get the new names, as read and as parked", async () => {
		const items = [
			item("BANANA", "Banana"),
			item("SACOS", "Bin bags"),
			item("ZRG", "Zorgle", worldFoods),
			item("NOVO", "Quokka jam", cans),
		];
		await save(ANA, item("ZRG", "Zorgle", worldFoods));
		const parked = await wait(ANA, items, { parked: true });
		const fresh = await wait(RUI, items, { parked: false });
		const { summary } = await moveAll();
		const expected = [
			"BANANA: PRODUCE / Fresh Fruit / Bananas",
			"SACOS: OTHER / Not Food / Bin bags, not food",
			"ZRG: OTHER / Other Food / Zorgle",
			// Nobody can be sure of this one, and someone goes over it anyway.
			"NOVO: PANTRY / Cans & Jars / Quokka jam",
		];
		expect(await reviewed(parked, ANA)).toEqual({
			extracted: expected,
			draft: expected,
		});
		expect(await reviewed(fresh, RUI)).toEqual({
			extracted: expected,
			draft: null,
		});
		expect(summary.reviewCount).toBe(2);
		expect((await mover.listOldProducts()).moves).toEqual([]);
	});

	it("still save from a page opened before the move, and can be moved again", async () => {
		await save(
			ANA,
			item("BANANA", "Banana"),
			item("ZRG", "Zorgle", worldFoods),
		);
		await moveAll();
		// The page was open all along, so it sends the names it had.
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: extracted(
						item("BANANA", "Banana"),
						item("ZRG", "Zorgle", worldFoods),
					),
					source: {
						publicId: newId(),
						filename: "receipt.pdf",
						contentType: "application/pdf",
					},
				},
			],
			ANA,
		);
		expect(new Set(await savedAs())).toEqual(
			new Set([
				"ana BANANA: Bananas (PRODUCE:fresh-fruit)",
				// The app takes a name that isn't listed for one Ana wants.
				"ana BANANA: Banana (PRODUCE:fresh-fruit, ana's)",
				// One product with one home, which that save has put back.
				"ana ZRG: Zorgle (PANTRY:world-foods, ana's)",
			]),
		);
		expect(await dangling()).toEqual([]);
		await moveAll();
		expect(await savedAs()).toContain(
			"ana ZRG: Zorgle (OTHER:other-food, ana's)",
		);
		expect((await mover.listOldProducts()).moves).toEqual([]);
	});
});

describe("something saved in between", () => {
	it("leaves out what isn't as the file has it, and says so", async () => {
		const banana = item("BANANA", "Banana");
		await save(ANA, banana, item("SACOS", "Bin bags"));
		const file = await listFile();
		await save(RUI, banana);
		const plan = await mover.planMove(file);
		expect(plan.summary.leftOut).toEqual([
			{ name: "Banana", reason: "1 item in the file, 2 now" },
		]);
		await writer.applyMove(plan);
		expect(await savedAs()).toEqual([
			"ana BANANA: Banana (PRODUCE:fresh-fruit)",
			"ana SACOS: Bin bags (OTHER:not-food, not food)",
			"rui BANANA: Banana (PRODUCE:fresh-fruit)",
		]);
		expect(plan.summary.stayingCount).toBe(1);
	});

	it("notices the same number of items of someone else", async () => {
		const banana = item("BANANA", "Banana");
		const receiptId = await save(ANA, banana);
		const file = await listFile();
		await db
			.delete(schema.receiptItems)
			.where(eq(schema.receiptItems.receiptId, receiptId));
		await save(RUI, banana);
		const { summary } = await mover.planMove(file);
		expect(summary.leftOut).toHaveLength(1);
	});

	it.each([
		[
			"an item",
			async () => {
				await save(RUI, item("BANANA", "Banana"));
			},
		],
		[
			"a printed name",
			async () => {
				await save(RUI, item("BANANA NEW", "Banana"));
			},
		],
		[
			"a learned name",
			async () => {
				await learn(item("BANANA", "Banana"), { userId: ANA });
			},
		],
		[
			"a product of the same name",
			async () => {
				await addOwn(ANA, item("ATAC", "Shoe laces", cans));
			},
		],
		[
			"a waiting receipt",
			async () => {
				await db.update(schema.pendingReceipts).set({
					extracted: extracted(item("BANANA", "Banana"), item("X", "Banana")),
				});
			},
		],
		[
			"a review, parked for the first time,",
			async () => {
				await db
					.update(schema.pendingReceipts)
					.set({
						draft: createReceiptDraft(extracted(item("BANANA", "Banana"))),
					})
					.where(eq(schema.pendingReceipts.userId, RUI));
			},
		],
	])("changes nothing at all when %s is saved after the plan", async (_, saveMore) => {
		await saveALot();
		const plan = await mover.planMove(await listFile());
		await saveMore();
		const before = await everything();
		const error = await writer.applyMove(plan).then(
			() => null,
			(reason: unknown) => reason,
		);
		expect(writer.wasOvertaken(error)).toBe(true);
		expect(await everything()).toEqual(before);
		expect((await writer.readStanding(plan.record)).isMoved).toBe(false);
		// And it goes through the next time.
		await moveAll();
		expect(await dangling()).toEqual([]);
	});

	it("adds nothing for an account that is deleted after the plan", async () => {
		const laces = item("ATAC", "Shoe laces", notFood);
		const own = await addOwn(RUI, laces);
		await save(RUI, item("ATAC PRIVATE", "Shoe laces", notFood));
		await save(ANA, laces);
		const plan = await mover.planMove(await listFile());
		await db.run(sql`pragma foreign_keys = off`);
		await db.delete(schema.receiptItems);
		await db.delete(schema.receipts);
		await db.delete(schema.productTypes).where(eq(schema.productTypes.id, own));
		const before = await everything();
		const error = await writer.applyMove(plan).then(
			() => null,
			(reason: unknown) => reason,
		);
		expect(writer.wasOvertaken(error)).toBe(true);
		expect(await everything()).toEqual(before);
		await db.run(sql`pragma foreign_keys = on`);
	});

	it("doesn't bring back a product of an account that is deleted after the plan", async () => {
		await addOwn(RUI, item("ZRG", "Zorgle", worldFoods));
		const plan = await mover.planMove(await listFile());
		expect(plan.record.places).toHaveLength(1);
		await db.run(sql`pragma foreign_keys = off`);
		await db.delete(schema.productTypes).where(sql`user_id is not null`);
		await db.delete(schema.user).where(eq(schema.user.id, RUI));
		const before = await everything();
		const error = await writer.applyMove(plan).then(
			() => null,
			(reason: unknown) => reason,
		);
		expect(writer.wasOvertaken(error)).toBe(true);
		expect(await everything()).toEqual(before);
		await db.insert(schema.user).values({ id: RUI, email: "rui@example.test" });
		await db.run(sql`pragma foreign_keys = on`);
	});

	it("leaves out items of no account", async () => {
		await db.run(sql`pragma foreign_keys = off`);
		await save("user-gone", item("BANANA", "Banana"));
		const { record, summary } = await moveAll();
		expect(summary.leftOut).toEqual([
			{ name: "Banana", reason: "some of it belongs to no account" },
		]);
		expect(writer.changesNothing(record)).toBe(true);
		await db.delete(schema.receiptItems);
		await db.delete(schema.receipts);
		await db.run(sql`pragma foreign_keys = on`);
	});
});

describe("undoing", () => {
	it("puts everything back as it was, once", async () => {
		await saveALot();
		const before = await everything();
		const { record } = await moveAll();
		expect(await everything()).not.toEqual(before);
		expect((await writer.readStanding(record)).isMoved).toBe(true);

		await writer.undoMove(record);
		expect(await everything()).toEqual(before);
		expect(await writer.readStanding(record)).toEqual({
			isMoved: false,
			notBack: { items: [], aliases: [], reviewCount: 0, products: [] },
			stillThere: [],
		});
		await writer.undoMove(record);
		expect(await everything()).toEqual(before);
	});

	it("puts back rows it had to make places for", async () => {
		await save(ANA, item("BANANA", "Banana"));
		const listed = listedProductNamed("Bananas");
		if (!listed) throw new Error("Bananas aren't on the list.");
		// Before the list was ever synced.
		const home = homeIdOf(listed);
		await db.delete(schema.productTypes).where(sql`id not like '%:%'`);
		await db.delete(schema.subcategories).where(sql`id <> ${home}`);
		const before = await everything();
		const { record } = await moveAll(
			sendTo("Banana", "Spices & Herbs / Banana dust"),
		);
		expect(await savedAs()).toEqual([
			`ana BANANA: Banana dust (${SPICES}, ana's)`,
		]);
		await writer.undoMove(record);
		expect(await everything()).toEqual(before);
	});

	it("leaves what someone changed since, and says what that is", async () => {
		const banana = item("BANANA", "Banana");
		const laces = item("ATAC", "Shoe laces", notFood);
		const edited = await save(ANA, banana, laces);
		await save(RUI, banana);
		const aliasId = await learn(banana, { userId: ANA });
		const waiting = await wait(ANA, [banana], { parked: false });
		const { record } = await moveAll();

		// Ana edits a receipt, which saves its items anew.
		const { items, types, products } = await everything();
		const mine = items.filter(({ receiptId }) => receiptId === edited);
		await db
			.delete(schema.receiptItems)
			.where(eq(schema.receiptItems.receiptId, edited));
		await db
			.insert(schema.receiptItems)
			.values(mine.map((row) => ({ ...row, id: newId() })));
		// And changes the learned name, and saves the waiting receipt.
		const own = types.find(({ userId }) => userId === ANA);
		const ownRow = products.find((row) => row.productTypeId === own?.id);
		if (!ownRow) throw new Error("Ana has no product.");
		await db
			.update(schema.productAliases)
			.set({ productId: ownRow.id })
			.where(eq(schema.productAliases.id, aliasId));
		await db
			.delete(schema.pendingReceipts)
			.where(eq(schema.pendingReceipts.id, waiting));

		await writer.undoMove(record);
		expect(await writer.readStanding(record)).toEqual({
			isMoved: false,
			notBack: {
				items: [
					{ name: "Banana", count: 1, of: 2 },
					{ name: "Shoe laces", count: 1, of: 1 },
				],
				aliases: ["BANANA"],
				reviewCount: 1,
				products: [],
			},
			stillThere: ["Shoe laces"],
		});
		expect(await savedAs()).toEqual([
			"ana ATAC: Shoe laces (OTHER:not-food, ana's, not food)",
			"ana BANANA: Bananas (PRODUCE:fresh-fruit)",
			"rui BANANA: Banana (PRODUCE:fresh-fruit)",
		]);
		expect(await dangling()).toEqual([]);
		// Everything can be moved again from there.
		await moveAll();
		expect(await savedAs()).toContain(
			"rui BANANA: Bananas (PRODUCE:fresh-fruit)",
		);
	});

	it("keeps a product where it is if something was saved under it since", async () => {
		const zorgle = item("ZRG", "Zorgle", worldFoods);
		const own = await addOwn(ANA, zorgle);
		await db
			.insert(schema.products)
			.values({ id: "zrg", rawName: "ZRG", productTypeId: own });
		const receiptId = await save(ANA, item("ATAC", "Shoe laces", notFood));
		const saveOne = () =>
			db.insert(schema.receiptItems).values({
				id: newId(),
				receiptId,
				productId: "zrg",
				quantity: 1,
				unitPriceCents: 100,
				totalPriceCents: 100,
			});
		await saveOne();
		const before = await everything();
		const { record } = await moveAll();
		await writer.undoMove(record);
		expect(await everything()).toEqual(before);

		const again = await moveAll(sendTo("Zorgle", "Not Food / Zorgle"));
		await saveOne();
		await db
			.update(schema.receiptItems)
			.set({ pantryRelevant: false })
			.where(eq(schema.receiptItems.productId, "zrg"));
		await writer.undoMove(again.record);
		const { notBack } = await writer.readStanding(again.record);
		expect(notBack).toEqual({
			// It isn't food where the product stays.
			items: [{ name: "Zorgle", count: 1, of: 1 }],
			aliases: [],
			reviewCount: 0,
			products: ["Zorgle"],
		});
		expect(await savedAs()).toEqual([
			"ana ATAC: Shoe laces (OTHER:not-food, not food)",
			"ana ZRG: Zorgle (OTHER:not-food, ana's, not food)",
			"ana ZRG: Zorgle (OTHER:not-food, ana's, not food)",
		]);
	});

	it("copes with an account that has gone since", async () => {
		await addOwn(RUI, item("ZRG", "Zorgle", worldFoods));
		await save(ANA, item("ZRG", "Zorgle", worldFoods));
		const { record } = await moveAll(sendTo("Zorgle", "Bananas"));
		await db.run(sql`pragma foreign_keys = off`);
		await db.delete(schema.user).where(eq(schema.user.id, RUI));
		await writer.undoMove(record);
		expect(await dangling()).toEqual([]);
		const { notBack } = await writer.readStanding(record);
		expect(notBack.products).toEqual(["Zorgle"]);
		await db.insert(schema.user).values({ id: RUI, email: "rui@example.test" });
		await db.run(sql`pragma foreign_keys = on`);
	});

	it("refuses a file that isn't its own", () => {
		expect(() => writer.parseMoveRecord("{}")).toThrow("isn't an undo file");
		expect(() => writer.parseMoveRecord("Bananas")).toThrow(
			"isn't an undo file",
		);
	});
});
