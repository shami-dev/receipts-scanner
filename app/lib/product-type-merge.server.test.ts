import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { and, eq, isNull } from "drizzle-orm";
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
import { normalizeProductName } from "~/lib/product-name";
import { oldProductTypeIdFor, subcategoryIdFor } from "~/lib/receipt-taxonomy";

/**
 * Against a real, temporary database, as in `receipts.server.test.ts`: a merge
 * is all about which rows point where, and foreign keys have to hold. The
 * receipts are made up.
 */
vi.mock("~/lib/cloudinary.server", () => ({
	deleteReceiptFile: async () => undefined,
}));

const directory = mkdtempSync(join(tmpdir(), "product-type-merge-"));
const databaseUrl = `file:${join(directory, "test.db")}`;
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let db: typeof import("../../db")["db"];
let schema: typeof import("../../db")["schema"];
let merge: typeof import("~/lib/product-type-merge.server");
let receiptsServer: typeof import("~/lib/receipts.server");

const ANA = "user-ana";
const RUI = "user-rui";
const BANANA = "PRODUCE:fresh-fruit:banana";
const BANANAS = "PRODUCE:fresh-fruit:bananas";
const BANANNA = "PRODUCE:fresh-fruit:bananna";
const LEMONS = "PRODUCE:fresh-fruit:lemons";
const CARROTS = "PRODUCE:fresh-vegetables:carrots";

type Line = ExtractedReceipt["receipt"]["items"][number];

function line(
	rawName: string,
	productType: string,
	overrides: Partial<Line> = {},
): Line {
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

/**
 * Saves a receipt the way the app did before there was a product list, which is
 * where the names to merge come from: a product type per name and subcategory,
 * and an alias shared by everyone, or the account's own when it disagreed.
 */
async function save(userId: string, ...items: Line[]): Promise<void> {
	const newId = () => crypto.randomUUID();
	await db
		.insert(schema.stores)
		.values({ id: "store", name: "MERCADO TESTE" })
		.onConflictDoNothing();
	const receiptId = newId();
	await db.insert(schema.receipts).values({
		id: receiptId,
		userId,
		storeId: "store",
		transactionDate: new Date("2026-12-01T12:00:00Z"),
		totalPaidCents: items.length * 100,
		currency: "EUR",
	});
	for (const { rawName, productType, category, subcategory } of items) {
		const subcategoryId = subcategoryIdFor(category, subcategory);
		await db
			.insert(schema.categories)
			.values({ id: category, name: category })
			.onConflictDoNothing();
		await db
			.insert(schema.subcategories)
			.values({ id: subcategoryId, name: subcategory, categoryId: category })
			.onConflictDoNothing();
		const productTypeId = oldProductTypeIdFor(subcategoryId, productType);
		await db
			.insert(schema.productTypes)
			.values({ id: productTypeId, name: productType, subcategoryId })
			.onConflictDoNothing();
		const ofIt = and(
			eq(schema.products.rawName, rawName),
			eq(schema.products.productTypeId, productTypeId),
		);
		if (!(await db.query.products.findFirst({ where: ofIt }))) {
			await db
				.insert(schema.products)
				.values({ id: newId(), rawName, productTypeId });
		}
		const product = await db.query.products.findFirst({ where: ofIt });
		if (!product) throw new Error("The product wasn't saved.");
		await db.insert(schema.receiptItems).values({
			id: newId(),
			receiptId,
			productId: product.id,
			quantity: 1,
			unitPriceCents: 100,
			totalPriceCents: 100,
		});
		const normalizedName = normalizeProductName(rawName);
		const shared = await db.query.productAliases.findFirst({
			where: and(
				eq(schema.productAliases.normalizedName, normalizedName),
				isNull(schema.productAliases.userId),
			),
		});
		if (shared?.productId === product.id) continue;
		await db
			.insert(schema.productAliases)
			.values({
				id: newId(),
				normalizedName,
				productId: product.id,
				userId: shared ? userId : null,
			})
			.onConflictDoNothing();
	}
}

/** Every row a merge could touch, for comparing before and after. */
async function everything() {
	const byId = <T extends { id: string }>(rows: T[]) =>
		rows.sort((a, b) => a.id.localeCompare(b.id));
	return {
		types: byId(await db.select().from(schema.productTypes)),
		products: byId(await db.select().from(schema.products)),
		items: byId(await db.select().from(schema.receiptItems)),
		aliases: byId(await db.select().from(schema.productAliases)),
	};
}

/** The saved items as "printed name: product type", sorted. */
async function itemTypes(): Promise<string[]> {
	const { items, products, types } = await everything();
	return items
		.map(({ productId }) => {
			const product = products.find(({ id }) => id === productId);
			const type = types.find(({ id }) => id === product?.productTypeId);
			return `${product?.rawName}: ${type?.name}`;
		})
		.sort();
}

const NAMES: Record<string, string> = {
	[BANANA]: "Banana",
	[BANANAS]: "Bananas",
	[BANANNA]: "Bananna",
	[LEMONS]: "Lemons",
	[CARROTS]: "Carrots",
};

function plan(...pairs: [from: string, to: string][]) {
	return merge.planProductTypeMerge(
		pairs.map(([fromId, toId]) => ({
			fromId,
			fromName: NAMES[fromId],
			toId,
			toName: NAMES[toId],
		})),
		databaseUrl,
	);
}

async function mergeAll(...pairs: [from: string, to: string][]) {
	const record = await plan(...pairs);
	await merge.applyProductTypeMerge(record);
	// Through text, as the command reads it back from a file.
	return merge.parseMergeRecord(JSON.stringify(record));
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	({ db, schema } = await import("../../db"));
	merge = await import("~/lib/product-type-merge.server");
	receiptsServer = await import("~/lib/receipts.server");
	await db.insert(schema.user).values([
		{ id: ANA, email: "ana@example.test" },
		{ id: RUI, email: "rui@example.test" },
	]);
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(async () => {
	await db.delete(schema.receiptItems);
	await db.delete(schema.receiptExtractions);
	await db.delete(schema.receipts);
	await db.delete(schema.productAliases);
	await db.delete(schema.products);
	await db.delete(schema.productTypes);
});

describe("findSimilarProductTypes", () => {
	it("pairs similar names in a subcategory, keeping the one used most", async () => {
		await save(
			ANA,
			line("BANANA", "Banana"),
			line("BANANA IMP", "Bananas"),
			line("BANANA BIO", "Bananas"),
			line("MACA V", "Red Apples"),
			line("MACA G", "Green Apples"),
			// The same word elsewhere is another product type.
			line("BANANA DESIDRATADA", "Banana", {
				category: "SNACKS",
				subcategory: "Nuts & Dried Fruit",
			}),
		);
		await save(RUI, line("BANANA IMP", "Bananas"));

		const pairs = await merge.findSimilarProductTypes();
		expect(pairs).toEqual([
			{
				from: {
					id: BANANA,
					name: "Banana",
					place: "Fruit & Vegetables / Fresh Fruit",
					itemCount: 1,
					accountCount: 1,
				},
				to: {
					id: BANANAS,
					name: "Bananas",
					place: "Fruit & Vegetables / Fresh Fruit",
					itemCount: 3,
					accountCount: 2,
				},
			},
		]);
	});

	it("pairs three spellings with the one kept", async () => {
		await save(
			ANA,
			line("A", "Bananas"),
			line("B", "Bananas"),
			line("C", "Banana"),
			line("D", "Bananna"),
		);
		const pairs = await merge.findSimilarProductTypes();
		expect(pairs.map(({ from, to }) => [from.id, to.id])).toEqual([
			[BANANA, BANANAS],
			[BANANNA, BANANAS],
		]);
	});

	it("keeps the one on the product list, however little it is used", async () => {
		await save(ANA, line("A", "Banana"), line("B", "Banana"));
		await db.insert(schema.productTypes).values({
			id: "bananas",
			name: "Bananas",
			subcategoryId: "PRODUCE:fresh-fruit",
		});
		const pairs = await merge.findSimilarProductTypes();
		expect(pairs.map(({ from, to }) => [from.id, to.id])).toEqual([
			[BANANA, "bananas"],
		]);
		await expect(
			merge.planProductTypeMerge(
				[
					{
						fromId: "bananas",
						fromName: "Bananas",
						toId: BANANA,
						toName: "Banana",
					},
				],
				databaseUrl,
			),
		).rejects.toThrow("only be kept");
	});

	it("pairs the same name with the one on the list, and others with it too", async () => {
		await save(ANA, line("A", "Bananas"), line("B", "Banana"));
		await db.insert(schema.productTypes).values({
			id: "bananas",
			name: "Bananas",
			subcategoryId: "PRODUCE:fresh-fruit",
		});
		const pairs = await merge.findSimilarProductTypes();
		expect(pairs.map(({ from, to }) => [from.id, to.id]).sort()).toEqual([
			[BANANA, "bananas"],
			[BANANAS, "bananas"],
		]);
		await merge.applyProductTypeMerge(
			await merge.planProductTypeMerge(
				pairs.map(({ from, to }) => ({
					fromId: from.id,
					fromName: from.name,
					toId: to.id,
					toName: to.name,
				})),
				databaseUrl,
			),
		);
		expect(await itemTypes()).toEqual(["A: Bananas", "B: Bananas"]);
	});

	it("leaves out what an account added", async () => {
		await save(ANA, line("A", "Finger limes"));
		await db.insert(schema.productTypes).values({
			id: "added-by-rui",
			name: "Finger lime",
			nameKey: "finger-lime",
			userId: RUI,
			subcategoryId: "PRODUCE:fresh-fruit",
		});
		expect(await merge.findSimilarProductTypes()).toEqual([]);
		await expect(
			merge.planProductTypeMerge(
				[
					{
						fromId: "PRODUCE:fresh-fruit:finger-limes",
						fromName: "Finger limes",
						toId: "added-by-rui",
						toName: "Finger lime",
					},
				],
				databaseUrl,
			),
		).rejects.toThrow("Finger lime was added by one account");
	});

	it("leaves unnamed product types out", async () => {
		await save(ANA, line("A", "Bananas"));
		await db.insert(schema.productTypes).values([
			{ id: "blank-1", name: "", subcategoryId: "PRODUCE:fresh-fruit" },
			{ id: "blank-2", name: " ", subcategoryId: "PRODUCE:fresh-fruit" },
		]);
		expect(await merge.findSimilarProductTypes()).toEqual([]);
	});
});

describe("merging", () => {
	/** "BANANA" is saved under both names, "BANANA BIO" under one only. */
	async function saveBothSpellings() {
		await save(ANA, line("BANANA", "Bananas"), line("LIMAO", "Lemons"));
		await save(RUI, line("BANANA", "Banana"), line("BANANA BIO", "Banana"));
	}

	it("files every item under the kept name, for every account", async () => {
		await saveBothSpellings();
		await mergeAll([BANANA, BANANAS]);

		expect(await itemTypes()).toEqual([
			"BANANA BIO: Bananas",
			"BANANA: Bananas",
			"BANANA: Bananas",
			"LIMAO: Lemons",
		]);
		const { types, products, aliases } = await everything();
		expect(types.map(({ id }) => id)).not.toContain(BANANA);
		// One product per printed name, and no alias pointing at a lost one.
		expect(products.map(({ rawName }) => rawName).sort()).toEqual([
			"BANANA",
			"BANANA BIO",
			"LIMAO",
		]);
		const productIds = products.map(({ id }) => id);
		for (const alias of aliases) expect(productIds).toContain(alias.productId);
		expect(await merge.findSimilarProductTypes()).toEqual([]);
	});

	it("changes the product type of an item and nothing else about it", async () => {
		await saveBothSpellings();
		const before = await everything();
		await mergeAll([BANANA, BANANAS]);
		const after = await everything();
		const withoutProduct = (items: typeof before.items) =>
			items.map(({ productId: _, ...rest }) => rest);
		expect(withoutProduct(after.items)).toEqual(withoutProduct(before.items));
	});

	it("reads the next scan under the kept name", async () => {
		await saveBothSpellings();
		await mergeAll([BANANA, BANANAS]);
		const scan = (rawName: string): ExtractedReceipt => ({
			store: { name: "MERCADO TESTE", address: null },
			receipt: {
				transactionDate: "2026-12-02",
				totalPaidCents: 100,
				currency: "EUR",
				items: [line(rawName, "Banana")],
			},
		});
		for (const rawName of ["BANANA", "BANANA BIO"]) {
			const learned = await receiptsServer.withLearnedClassifications(
				scan(rawName),
				RUI,
			);
			expect(learned.receipt.items[0].productType).toBe("Bananas");
		}
	});

	it("can be undone, down to the last row", async () => {
		await saveBothSpellings();
		const before = await everything();
		const record = await mergeAll([BANANA, BANANAS]);
		expect(await everything()).not.toEqual(before);

		await merge.undoProductTypeMerge(record);
		expect(await everything()).toEqual(before);
		await merge.undoProductTypeMerge(record);
		expect(await everything()).toEqual(before);
	});

	it("merges two names into one when they share a product, and back", async () => {
		await save(ANA, line("PRATA", "Bananas"), line("BIO", "Banana"));
		await save(RUI, line("BIO", "Bananna"), line("PRATA", "Bananna"));
		const before = await everything();

		const record = await mergeAll([BANANA, BANANAS], [BANANNA, BANANAS]);
		expect(await itemTypes()).toEqual([
			"BIO: Bananas",
			"BIO: Bananas",
			"PRATA: Bananas",
			"PRATA: Bananas",
		]);
		expect((await everything()).products).toHaveLength(2);

		await merge.undoProductTypeMerge(record);
		expect(await everything()).toEqual(before);
	});

	it("takes along a receipt saved after the plan was made", async () => {
		await saveBothSpellings();
		const record = await plan([BANANA, BANANAS]);
		await save(RUI, line("BANANA", "Banana"), line("BANANA NOVA", "Banana"));
		await merge.applyProductTypeMerge(record);
		const types = await itemTypes();
		expect(types.filter((type) => type.endsWith(": Bananas"))).toHaveLength(5);
	});

	it("leaves an item alone on undo if it got another type since", async () => {
		await saveBothSpellings();
		const record = await mergeAll([BANANA, BANANAS]);
		const { items, products } = await everything();
		const lemon = products.find(({ rawName }) => rawName === "LIMAO");
		const [product] = record.merges[0].products;
		const edited = items.find(({ id }) => id === product.itemIds[0]);
		if (!lemon || !edited) throw new Error("The made-up receipts changed.");
		await db
			.update(schema.receiptItems)
			.set({ productId: lemon.id })
			.where(eq(schema.receiptItems.id, edited.id));
		await merge.undoProductTypeMerge(record);
		const after = (await everything()).items.find(({ id }) => id === edited.id);
		expect(after?.productId).toBe(lemon.id);
	});

	it("can be undone when the kept name got the same product meanwhile", async () => {
		await save(ANA, line("LIMAO", "Lemons"), line("PRATA", "Bananas"));
		await save(RUI, line("BANANA", "Banana"));
		const record = await plan([BANANA, BANANAS]);
		await save(ANA, line("BANANA", "Bananas"));
		await merge.applyProductTypeMerge(record);

		const [undone] = await merge.undoProductTypeMerge(record);
		expect(undone).toMatchObject({ itemsBefore: 1, itemsNow: 1 });
		expect(await itemTypes()).toEqual([
			"BANANA: Banana",
			"BANANA: Bananas",
			"LIMAO: Lemons",
			"PRATA: Bananas",
		]);
	});

	it("says how many items came back on undo", async () => {
		await saveBothSpellings();
		const record = await mergeAll([BANANA, BANANAS]);
		// What an edited receipt does: the same item, saved under a new id.
		const both = record.merges[0].products.find(
			({ rawName }) => rawName === "BANANA",
		);
		if (!both) throw new Error("The made-up receipts changed.");
		await db
			.update(schema.receiptItems)
			.set({ id: "saved-anew" })
			.where(eq(schema.receiptItems.id, both.itemIds[0]));
		expect(await merge.undoProductTypeMerge(record)).toEqual([
			{ from: "Banana", to: "Bananas", itemsBefore: 2, itemsNow: 1 },
		]);
	});

	it("won't undo a merge whose kept name was merged away later", async () => {
		await saveBothSpellings();
		const first = await mergeAll([BANANA, BANANAS]);
		const second = await mergeAll([BANANAS, LEMONS]);
		const before = await everything();
		await expect(merge.undoProductTypeMerge(first)).rejects.toThrow(
			"undo that first",
		);
		expect(await everything()).toEqual(before);
		await merge.undoProductTypeMerge(second);
		await merge.undoProductTypeMerge(first);
		expect(await itemTypes()).toContain("BANANA BIO: Banana");
	});

	it("refuses names that don't belong to the ids", async () => {
		await saveBothSpellings();
		await expect(
			merge.planProductTypeMerge(
				[
					{
						fromId: BANANA,
						fromName: "Bananas",
						toId: BANANAS,
						toName: "Banana",
					},
				],
				databaseUrl,
			),
		).rejects.toThrow("don't match");
	});

	it("refuses pairs that can't be right, and writes nothing", async () => {
		await saveBothSpellings();
		await save(
			ANA,
			line("CENOURA", "Carrots", { subcategory: "Fresh Vegetables" }),
		);
		const before = await everything();
		await expect(mergeAll([BANANA, "gone"])).rejects.toThrow("Make a new list");
		await expect(mergeAll([BANANA, BANANA])).rejects.toThrow("itself");
		await expect(mergeAll([BANANA, CARROTS])).rejects.toThrow("different");
		await expect(mergeAll([BANANA, BANANAS], [BANANA, LEMONS])).rejects.toThrow(
			"twice",
		);
		await expect(
			mergeAll([BANANA, BANANAS], [BANANAS, LEMONS]),
		).rejects.toThrow("kept in one");
		expect(await everything()).toEqual(before);
	});
});
