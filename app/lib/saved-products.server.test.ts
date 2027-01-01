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
import { createReceiptDraft, updateItemField } from "~/lib/receipt-draft";
import { savedReceiptToExtraction } from "~/lib/saved-receipt-draft";

/**
 * The three kinds of product an item can be saved as (`db/schema.ts`): on the
 * list, added by an account, or from before there was a list. Against a real,
 * temporary database, since most of it is upserts and what they leave alone.
 */

vi.mock("~/lib/cloudinary.server", () => ({ deleteReceiptFile: vi.fn() }));

const directory = mkdtempSync(join(tmpdir(), "saved-products-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Before anything imports db/config.ts, which resolves the target once.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

let server: typeof import("~/lib/receipts.server");
let removal: typeof import("~/lib/receipt-removal.server");
let sync: typeof import("~/lib/product-list-sync.server");
let db: typeof import("../../db").db;
let schema: typeof import("../../db").schema;

const ME = "user-1";
const OTHER = "user-2";

type Line = ExtractedReceipt["receipt"]["items"][number];

function line(rawName: string, overrides: Partial<Line> = {}): Line {
	return {
		rawName,
		category: "PRODUCE",
		subcategory: "Fresh Fruit",
		productType: "Bananas",
		pantryRelevant: true,
		quantity: 1,
		unit: "pieces",
		unitPriceCents: 100,
		grossPriceCents: 100,
		discountCents: 0,
		totalPriceCents: 100,
		taxClass: "A",
		taxRatePercent: 6,
		...overrides,
	};
}

const BLACK_GARLIC = {
	subcategory: "Fresh Vegetables",
	productType: "Black garlic",
} as const;

const UNSURE_HAKE = {
	productId: "frozen-hake",
	choices: ["frozen-hake", "hake"],
};

function receipt(...items: Line[]): ExtractedReceipt {
	return {
		store: { name: "Loja A", address: null },
		receipt: {
			transactionDate: "2026-08-20T12:00:00",
			totalPaidCents: items.length * 100,
			currency: "EUR",
			items,
		},
	};
}

const save = (userId: string, ...items: Line[]) =>
	server.persistExtractedReceipts(
		[
			{
				data: receipt(...items),
				source: { publicId: "p", filename: "f.jpg", contentType: "image/jpeg" },
			},
		],
		userId,
	);

const open = async (userId: string, ...items: Line[]) =>
	(await server.withLearnedClassifications(receipt(...items), userId)).receipt
		.items;

/** The account's saved items in order, each with the product it is under. */
async function saved(userId = ME) {
	return db
		.select({
			rawName: schema.products.rawName,
			productId: schema.receiptItems.productId,
			typeId: schema.productTypes.id,
			name: schema.productTypes.name,
			subcategoryId: schema.productTypes.subcategoryId,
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
		)
		.where(eq(schema.receipts.userId, userId))
		.orderBy(sql`${schema.receiptItems}.rowid`);
}

/** Every learned name, as whose it is and which product it means. */
async function learned() {
	const rows = await db
		.select({
			name: schema.productAliases.normalizedName,
			userId: schema.productAliases.userId,
			typeId: schema.products.productTypeId,
		})
		.from(schema.productAliases)
		.innerJoin(
			schema.products,
			eq(schema.productAliases.productId, schema.products.id),
		)
		.orderBy(
			schema.productAliases.userId,
			schema.productAliases.normalizedName,
		);
	return rows;
}

/** A saved receipt as the edit page sends it when nothing is changed. */
async function reopened(id: string): Promise<ExtractedReceipt> {
	const detail = await server.getReceiptForUser(ME, id);
	if (!detail) throw new Error("The receipt is gone.");
	return savedReceiptToExtraction(detail);
}

/** A product as the app saved it before there was a list. */
async function oldProduct(
	rawName: string,
	name: string,
	subcategory: { id: string; name: string } = {
		id: "PRODUCE:fresh-fruit",
		name: "Fresh Fruit",
	},
) {
	const [categoryId] = subcategory.id.split(":");
	const typeId = `${subcategory.id}:${name.toLowerCase().replaceAll(" ", "-")}`;
	const productId = `old-${rawName}`;
	await db
		.insert(schema.categories)
		.values({ id: categoryId, name: categoryId })
		.onConflictDoNothing();
	await db
		.insert(schema.subcategories)
		.values({ ...subcategory, categoryId })
		.onConflictDoNothing();
	await db
		.insert(schema.productTypes)
		.values({ id: typeId, name, subcategoryId: subcategory.id })
		.onConflictDoNothing();
	await db
		.insert(schema.products)
		.values({ id: productId, rawName, productTypeId: typeId });
	return { typeId, productId };
}

const learn = (
	normalizedName: string,
	productId: string,
	userId: string | null = null,
) =>
	db
		.insert(schema.productAliases)
		.values({ id: `alias-${userId}`, normalizedName, productId, userId });

/** A receipt of the account's with these products on it, from back then. */
async function oldReceipt(...productIds: string[]) {
	await db
		.insert(schema.stores)
		.values({ id: "store", name: "LOJA A" })
		.onConflictDoNothing();
	await db.insert(schema.receipts).values({
		id: "old-receipt",
		userId: ME,
		storeId: "store",
		transactionDate: new Date("2026-07-01T12:00:00Z"),
		totalPaidCents: productIds.length * 100,
		currency: "EUR",
	});
	for (const [i, productId] of productIds.entries()) {
		await db.insert(schema.receiptItems).values({
			id: `old-item-${i}`,
			receiptId: "old-receipt",
			productId,
			quantity: 1,
			unitPriceCents: 100,
			totalPriceCents: 100,
		});
	}
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	server = await import("~/lib/receipts.server");
	removal = await import("~/lib/receipt-removal.server");
	sync = await import("~/lib/product-list-sync.server");
	({ db, schema } = await import("../../db"));
	await db.insert(schema.user).values([
		{ id: ME, email: "one@example.com" },
		{ id: OTHER, email: "two@example.com" },
	]);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	await db.delete(schema.receiptItems);
	await db.delete(schema.receipts);
	await db.delete(schema.productAliases);
	await db.delete(schema.products);
	await db.delete(schema.productTypes);
	await db.delete(schema.subcategories);
	await db.delete(schema.categories);
	await db.delete(schema.stores);
});

describe("a listed product", () => {
	it("is saved in its one home, wherever the name was typed", async () => {
		await save(
			ME,
			line("BANANA", {
				subcategory: "Fresh Vegetables",
				productType: " bananas ",
			}),
		);
		expect(await saved()).toMatchObject([
			{
				typeId: "bananas",
				name: "Bananas",
				subcategoryId: "PRODUCE:fresh-fruit",
			},
		]);
	});

	it("takes its food flag from the list", async () => {
		await save(
			ME,
			line("ESPONJA", { productType: "Cleaning products" }),
			line("BANANA", { pantryRelevant: false }),
		);
		expect((await saved()).map((item) => item.isFood)).toEqual([false, true]);
	});

	it("follows the list when it is renamed or moved there", async () => {
		// As if the list had said these when they were first saved.
		await save(ME, line("BANANA"), line("MACA", { productType: "Apples" }));
		const asItWas = () =>
			db.update(schema.productTypes).set({
				name: "Something else",
				subcategoryId: "PRODUCE:fresh-fruit",
			});
		await asItWas();

		await save(ME, line("BANANA"));
		// Landing on a product that is there already doesn't write it again.
		await save(ME, line("BANANA NOVA"));
		const names = async () =>
			(await db.select().from(schema.productTypes)).map(({ name }) => name);
		expect((await names()).sort()).toEqual(["Bananas", "Something else"]);

		await asItWas();
		expect(await sync.syncProductList()).toBe(2);
		expect((await names()).sort()).toEqual(["Apples", "Bananas"]);
		expect(await sync.syncProductList()).toBe(0);
	});
});

describe("an item left without a product name", () => {
	it("is the listed product its printed name is, wherever it was put", async () => {
		// The page asks for a product first (`productOf`).
		const moved = { subcategory: "Cut Fruit & Vegetables", productType: "" };
		await save(ME, line("BANANAS", moved));
		expect(await saved()).toMatchObject([
			{ typeId: "bananas", subcategoryId: "PRODUCE:fresh-fruit" },
		]);
	});
});

describe("a product an account adds", () => {
	it("is its own, even under a name another account has added", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));
		await save(OTHER, line("ALHO NEGRO", BLACK_GARLIC));

		const [mine] = await saved(ME);
		const [theirs] = await saved(OTHER);
		expect(mine.name).toBe("Black garlic");
		expect(theirs.typeId).not.toBe(mine.typeId);
	});

	it("is never taught to anyone else", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));

		expect(await learned()).toMatchObject([{ userId: ME }]);
		const scanned = line("ALHO NEGRO", { productType: "Figs" });
		expect(await open(OTHER, scanned)).toEqual([scanned]);
		expect(await open(ME, scanned)).toMatchObject([BLACK_GARLIC]);
	});

	it("isn't offered to anyone else even if a shared name pointed at it", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));
		const [{ productId }] = await saved(ME);
		await learn("ALHO NEGRO", productId);

		const scanned = line("ALHO NEGRO", { productType: "Figs" });
		expect(await open(OTHER, scanned)).toEqual([scanned]);
	});

	it("is one product however it is spelled, in the place it was last filed", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));
		await save(
			ME,
			line("ALHO PRETO", {
				category: "PANTRY",
				subcategory: "Spices & Herbs",
				productType: "black  GARLIC",
			}),
		);

		const items = await saved();
		expect(new Set(items.map((item) => item.typeId)).size).toBe(1);
		expect(
			items.map(({ name, subcategoryId }) => [name, subcategoryId]),
		).toEqual([
			["Black garlic", "PANTRY:spices-herbs"],
			["Black garlic", "PANTRY:spices-herbs"],
		]);
	});

	it("takes all its items along into and out of Not Food", async () => {
		const velas = { category: "OTHER", productType: "Beeswax" } as const;
		await save(ME, line("CERA", { ...velas, subcategory: "Other Food" }));
		await save(OTHER, line("CERA", { ...velas, subcategory: "Other Food" }));
		await save(ME, line("CERA 2", { ...velas, subcategory: "Not Food" }));
		expect((await saved()).map((item) => item.isFood)).toEqual([false, false]);
		expect((await saved(OTHER)).map((item) => item.isFood)).toEqual([true]);

		await save(ME, line("CERA 3", { ...velas, subcategory: "Other Food" }));
		expect((await saved()).map((item) => item.isFood)).toEqual([
			true,
			true,
			true,
		]);
	});

	it("is used when the scan suggests adding it again", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));
		const scanned = line("DENTES ALHO NEGRO 80G", {
			category: "PANTRY",
			subcategory: "Cans & Jars",
			productType: "Black Garlic",
			scanPick: {
				productId: null,
				choices: ["garlic"],
				suggested: { name: "Black Garlic", subcategoryId: "PANTRY:cans-jars" },
			},
		});

		const [item] = await open(ME, scanned);
		expect(item).toMatchObject(BLACK_GARLIC);
		// Its own by now, so there is nothing left to ask.
		expect(item.scanPick?.choices).toBeUndefined();
		expect(item.scanPick?.productId).toEqual(expect.any(String));
		expect(await open(OTHER, scanned)).toEqual([scanned]);
	});

	it("is asked about again once no receipt has it", async () => {
		await save(ME, line("ALHO NEGRO", BLACK_GARLIC));
		const [{ id }] = await db.select().from(schema.receipts);
		await removal.deleteReceipt(ME, id);

		const scanPick = {
			productId: null,
			choices: ["garlic"],
			suggested: { name: "Black garlic" },
		};
		const other = line("DENTES ALHO NEGRO 80G", { ...BLACK_GARLIC, scanPick });
		const same = line("ALHO NEGRO", { ...BLACK_GARLIC, scanPick });
		const [asked, known] = await open(ME, other, same);
		expect(asked).toEqual(other);
		// The same printed name is still what the account said it was.
		expect(known).toMatchObject(BLACK_GARLIC);
		expect(known.scanPick?.choices).toBeUndefined();
	});
});

describe("what a save learns from a new scan", () => {
	const sure = { scanPick: { productId: "bananas" } };

	it("shares a pick nobody changed, and records no fix", async () => {
		await save(ME, line("BANANA", sure));
		expect(await learned()).toEqual([
			{ name: "BANANA", userId: null, typeId: "bananas" },
		]);
	});

	it("remembers a changed pick as the account's own, the first time too", async () => {
		await save(ME, line("BANANA PAO", { ...sure, productType: "Plantains" }));
		expect(await learned()).toEqual([
			{ name: "BANANA PAO", userId: null, typeId: "plantains" },
			{ name: "BANANA PAO", userId: ME, typeId: "plantains" },
		]);
	});

	it("remembers an unsure pick the account confirmed, and asks no more", async () => {
		const asked = line("PESCADA", {
			category: "FROZEN",
			subcategory: "Frozen Meat & Fish",
			productType: "Frozen hake",
			scanPick: UNSURE_HAKE,
		});
		await save(ME, asked);
		expect((await learned()).filter(({ userId }) => userId)).toEqual([]);

		await save(ME, {
			...asked,
			scanPick: { ...UNSURE_HAKE, answered: true },
		});
		expect(await learned()).toContainEqual({
			name: "PESCADA",
			userId: ME,
			typeId: "frozen-hake",
		});
		const [item] = await open(ME, asked);
		expect(item.scanPick).toEqual({ productId: "frozen-hake" });
	});

	it("takes over a shared name that still means an old product", async () => {
		const old = await oldProduct("BANANA", "Banana");
		await learn("BANANA", old.productId);

		// Neither shown on review nor taken for a fix the account made.
		const scanned = line("BANANA", sure);
		expect(await open(ME, scanned)).toEqual([scanned]);
		await save(ME, scanned);
		expect(await learned()).toEqual([
			{ name: "BANANA", userId: null, typeId: "bananas" },
		]);

		await save(ME, scanned);
		expect(await learned()).toHaveLength(1);
	});

	it("leaves a shared name that means a listed product alone", async () => {
		await save(ME, line("BANANA PAO", { productType: "Plantains" }));
		// Left as the scan had it, an item says nothing about the name.
		await save(OTHER, line("BANANA PAO", sure));
		expect(await learned()).toEqual([
			{ name: "BANANA PAO", userId: null, typeId: "plantains" },
		]);
		const picked = { scanPick: { ...sure.scanPick, answered: true as const } };
		await save(OTHER, line("BANANA PAO", picked));
		expect(await learned()).toEqual([
			{ name: "BANANA PAO", userId: null, typeId: "plantains" },
			{ name: "BANANA PAO", userId: OTHER, typeId: "bananas" },
		]);
	});

	it("asks again about a shared answer the printed name disagrees with", async () => {
		await save(ME, line("BATATA DOCE", { productType: "Potatoes" }));
		const [item] = await open(OTHER, line("BATATA DOCE", sure));
		expect(item).toMatchObject({
			productType: "Potatoes",
			subcategory: "Fresh Vegetables",
			scanPick: { productId: "potatoes" },
		});
	});
});

describe("an account's own earlier answer", () => {
	it("beats the scan and leaves nothing to ask", async () => {
		await save(ME, line("BATATA", { productType: "Crisps" }));
		await save(ME, line("BATATA", { productType: "Potatoes" }));

		const [item] = await open(
			ME,
			line("BATATA", {
				productType: "Crisps",
				scanPick: { productId: "crisps", choices: ["crisps", "potatoes"] },
			}),
		);
		expect(item).toMatchObject({
			productType: "Potatoes",
			scanPick: { productId: "potatoes" },
		});
		expect(item.scanPick).not.toHaveProperty("choices");
	});

	it("reaches a review that was parked with the question open", async () => {
		const hake = {
			category: "FROZEN",
			subcategory: "Frozen Meat & Fish",
			productType: "Frozen hake",
			scanPick: UNSURE_HAKE,
		} as const;
		const asked = line("PESCADA", hake);
		const parked = updateItemField(
			createReceiptDraft(receipt(asked, line("BANANA"))),
			1,
			"rawName",
			"BANANA DA MADEIRA",
		);
		expect(await server.withParkedUpToDate(parked, ME)).toEqual(parked);

		const fresh = { category: "MEAT_SEAFOOD", productType: "Hake" } as const;
		await save(
			ME,
			line("PESCADA", {
				...fresh,
				subcategory: "Fresh Fish & Seafood",
				scanPick: { ...UNSURE_HAKE, answered: true },
			}),
		);
		const since = await server.withParkedUpToDate(parked, ME);
		expect(since.items[0].item).toMatchObject({
			...fresh,
			scanPick: { productId: "hake" },
		});
		expect(since.items[1]).toEqual(parked.items[1]);
		// Someone else's answer isn't the account's.
		expect(await server.withParkedUpToDate(parked, OTHER)).toEqual(parked);
	});

	it("isn't undone by a review that was opened before it", async () => {
		const stale = line("BATATA", {
			productType: "Crisps",
			category: "SNACKS",
			subcategory: "Crisps & Popcorn",
			scanPick: { productId: "crisps" },
		});
		await save(
			ME,
			line("BATATA", {
				productType: "Potatoes",
				subcategory: "Fresh Vegetables",
				scanPick: { productId: "crisps", answered: true },
			}),
		);
		const own = async () =>
			(await learned()).filter(({ userId }) => userId === ME);
		expect(await own()).toMatchObject([{ typeId: "potatoes" }]);
		await save(ME, stale);
		expect(await own()).toMatchObject([{ typeId: "potatoes" }]);
	});

	it("still does when it names an old product, and is saved there", async () => {
		const old = await oldProduct("SHIITAKE", "Dried mushroom mix", {
			id: "PANTRY:spices-herbs",
			name: "Spices & Herbs",
		});
		await learn("SHIITAKE", old.productId, ME);

		const [item] = await open(
			ME,
			line("SHIITAKE", { scanPick: { productId: "dried-shiitake" } }),
		);
		expect(item).toMatchObject({
			category: "PANTRY",
			subcategory: "Spices & Herbs",
			productType: "Dried mushroom mix",
		});

		await save(ME, item);
		expect(await saved()).toMatchObject([{ typeId: old.typeId }]);
		expect(await learned()).toEqual([
			{ name: "SHIITAKE", userId: ME, typeId: old.typeId },
		]);
	});

	it("moves to the listed product when that is what it says", async () => {
		const old = await oldProduct("BANANA", "Bananas");
		await learn("BANANA", old.productId, ME);

		const [item] = await open(ME, line("BANANA", { productType: "Figs" }));
		expect(item).toMatchObject({ productType: "Bananas" });
		await save(ME, item);
		expect(await learned()).toEqual([
			{ name: "BANANA", userId: ME, typeId: "bananas" },
		]);
	});
});

describe("a review parked before the list", () => {
	const inCans = {
		category: "PANTRY",
		subcategory: "Cans & Jars",
		productType: "bananas",
	} as const;
	const parked = () =>
		createReceiptDraft(
			receipt(line("BANANA", inCans), line("ALHO NEGRO", BLACK_GARLIC)),
		);

	it("shows a listed product where Save puts it, and leaves the rest", async () => {
		const { items } = await server.withParkedUpToDate(parked(), ME);
		expect(items[0].item).toMatchObject({
			rawName: "BANANA",
			productType: "Bananas",
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
		});
		expect(items[1]).toEqual(parked().items[1]);
	});

	it("leaves one that was learned as an old product, and so does Save", async () => {
		const old = await oldProduct("BANANA", "Bananas", {
			id: "PANTRY:cans-jars",
			name: "Cans & Jars",
		});
		await learn("BANANA", old.productId, ME);

		const draft = await server.withParkedUpToDate(parked(), ME);
		expect(draft).toEqual(parked());
		await save(ME, draft.items[0].item);
		expect(await saved()).toMatchObject([{ typeId: old.typeId }]);
		expect(await learned()).toEqual([
			{ name: "BANANA", userId: ME, typeId: old.typeId },
		]);
	});
});

describe("what was saved before the list", () => {
	const RENAMED = { id: "SNACKS:nuts-dried-fruit", name: "Nuts & Dried Fruit" };
	const RETIRED = { id: "PANTRY:world-foods", name: "World Foods" };

	it("opens, and stays where it is when saved unchanged", async () => {
		const almonds = await oldProduct("AMENDOA", "Almond snack", RENAMED);
		const nori = await oldProduct("NORI", "Nori sheets", RETIRED);
		const bananas = await oldProduct("BANANA", "Bananas");
		await oldReceipt(almonds.productId, nori.productId, bananas.productId);
		const before = await saved();

		const detail = await server.getReceiptForUser(ME, "old-receipt");
		if (!detail) throw new Error("The receipt is gone.");
		expect(detail.items.map((item) => item.subcategoryName)).toEqual([
			"Nuts, Seeds & Dried Fruit",
			"World Foods",
			"Fresh Fruit",
		]);
		await server.updateReceiptForUser(
			ME,
			"old-receipt",
			savedReceiptToExtraction(detail),
		);

		expect(await saved()).toEqual(before);
		expect(await learned()).toEqual([]);
	});

	it("counts with new receipts under one renamed subcategory", async () => {
		const old = await oldProduct("AMENDOA", "Almond snack", RENAMED);
		await oldReceipt(old.productId);
		await save(ME, line("NOZ", { productType: "Walnuts" }));

		const read = await server.getInsightReceiptsForUser(ME);
		const items = read.flatMap((receipt) => receipt.items);
		expect(items.map((item) => item.subcategoryId)).toEqual([
			RENAMED.id,
			RENAMED.id,
		]);
	});

	it("is where a review scanned back then is saved, as its names were", async () => {
		const old = await oldProduct("BANANA", "Banana");
		await learn("BANANA", old.productId);

		const parked = line("BANANA", { productType: "Banana" });
		expect(await open(ME, parked)).toEqual([parked]);
		await save(ME, parked);
		expect(await saved()).toMatchObject([{ typeId: old.typeId }]);
		expect(await learned()).toEqual([
			{ name: "BANANA", userId: null, typeId: old.typeId },
		]);
	});

	it("still takes a review filed under a renamed or retired subcategory", async () => {
		await save(
			ME,
			line("CAJU", {
				category: "SNACKS",
				subcategory: RENAMED.name,
				productType: "Cashews",
			}),
			line("NORI", {
				category: "PANTRY",
				subcategory: RETIRED.name,
				productType: "Nori sheets",
			}),
		);
		expect(await saved()).toMatchObject([
			{ typeId: "cashews", subcategoryId: RENAMED.id },
			{ name: "Nori sheets", subcategoryId: RETIRED.id },
		]);
	});

	it("stays what it is when only its printed name is corrected", async () => {
		// The account has since added a product with the same name elsewhere. It
		// must not follow the old item, nor the old item follow it.
		const old = await oldProduct("TANGELO KG", "Tangelo");
		await oldReceipt(old.productId);
		await save(
			ME,
			line("TANGELO", {
				subcategory: "Cut Fruit & Vegetables",
				productType: "Tangelo",
			}),
		);
		const edited = await reopened("old-receipt");
		edited.receipt.items[0].rawName = "TANGELO 1KG";
		await server.updateReceiptForUser(ME, "old-receipt", edited);

		const items = await saved();
		expect(items).toHaveLength(2);
		expect(items).toContainEqual(
			expect.objectContaining({ rawName: "TANGELO 1KG", typeId: old.typeId }),
		);
		expect(items).toContainEqual(
			expect.objectContaining({
				rawName: "TANGELO",
				subcategoryId: "PRODUCE:cut-fruit-vegetables",
			}),
		);
	});

	it("shares a receipt with an added product of the same name and place", async () => {
		const old = await oldProduct("TANGELO", "Tangelo");
		await learn("TANGELO", old.productId, ME);
		const tangelo = { productType: "Tangelo" };
		await save(ME, line("TANGELO", tangelo), line("MANDARIN BAG", tangelo));
		const before = await saved();
		const [, added] = before;
		expect(before[0].typeId).toBe(old.typeId);
		expect(added.typeId).not.toBe(old.typeId);

		// Saved again as it is, each stays where it was, and so does what was learned.
		const lessons = await learned();
		const [{ id }] = await db.select().from(schema.receipts);
		const edited = await reopened(id);
		await server.updateReceiptForUser(ME, id, edited);
		expect(await saved()).toEqual(before);
		expect(await learned()).toEqual(lessons);

		edited.receipt.items[1].rawName = "MANDARIN BAG 1KG";
		await server.updateReceiptForUser(ME, id, edited);
		expect((await saved()).map(({ typeId }) => typeId)).toEqual([
			old.typeId,
			added.typeId,
		]);
	});

	it("can be fixed on one receipt or on all of them", async () => {
		const old = await oldProduct("BANANA", "Banana");
		await oldReceipt(old.productId);
		await learn("BANANA", old.productId);
		await save(ME, line("BANANA", { productType: "Banana" }));
		const edited = await reopened("old-receipt");
		edited.receipt.items[0].productType = "Bananas";

		expect(
			await server.updateReceiptForUser(ME, "old-receipt", edited, [0]),
		).toEqual({ otherReceipts: 1 });
		expect((await saved()).map((item) => item.typeId)).toEqual([
			"bananas",
			"bananas",
		]);
	});

	it("gets no company: nothing new is saved as an old product", async () => {
		await save(
			ME,
			line("ALHO NEGRO", BLACK_GARLIC),
			line("BANANA"),
			line("TANGELO", { productType: "Tangelo" }),
		);
		const ids = (await db.select().from(schema.productTypes)).map(
			({ id }) => id,
		);
		expect(ids.filter((id) => id.includes(":"))).toEqual([]);
	});
});
