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
import type { ExtractedReceipt, ExtractionRecord } from "~/lib/openai.server";
import { chainOf } from "~/lib/store-chain";

/**
 * Entity resolution is a property of what ends up in the database after a
 * confirm, so these run against a real (temporary, local) libSQL file, the
 * same way `pending-receipt.server.test.ts` does. A fake would let the alias
 * table's unique indexes — the thing keeping a global alias unique — go
 * untested.
 *
 * Every product string below is invented rather than taken from the gold set,
 * which is gitignored and holds real purchases.
 */

// `deleteReceiptForUser` calls the real `deleteReceiptFile`, which needs
// Cloudinary credentials this suite has none of — mocked the same way
// `pending-receipt.server.test.ts` mocks it.
const { deleteReceiptFile } = vi.hoisted(() => ({
	deleteReceiptFile: vi.fn(async (_publicId: string) => undefined),
}));
vi.mock("~/lib/cloudinary.server", () => ({ deleteReceiptFile }));

const directory = mkdtempSync(join(tmpdir(), "receipts-server-"));
const databaseUrl = `file:${join(directory, "test.db")}`;

// Set before anything imports db/config.ts, which resolves the target once at
// module scope.
process.env.DB_FILE_NAME = databaseUrl;
process.env.DB_URL = "";
process.env.USE_REMOTE_DB = "";

type ReceiptsModule = typeof import("~/lib/receipts.server");
type DbModule = typeof import("../../db");

let receiptsServer: ReceiptsModule;
let db: DbModule["db"];
let schema: DbModule["schema"];

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

const source = {
	publicId: "receipts/user-1/abc.pdf",
	filename: "receipt.pdf",
	contentType: "application/pdf",
};

type Line = ExtractedReceipt["receipt"]["items"][number];

function line(overrides: Partial<Line> & Pick<Line, "rawName">): Line {
	return {
		category: "PRODUCE",
		subcategory: "Fresh Fruit",
		productType: "Banana",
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
 * A confirm payload as a tab opened before the per-line food flag shipped would
 * send it: no `pantryRelevant` on any line. The review payload is client JSON,
 * so this shape can genuinely still arrive, and the field it omits is named
 * here rather than cast away.
 */
type LegacyExtracted = {
	store: ExtractedReceipt["store"];
	receipt: Omit<ExtractedReceipt["receipt"], "items"> & {
		items: Omit<Line, "pantryRelevant">[];
	};
};

function receipt(
	storeName: string,
	items: Line[],
	totalPaidCents = items.reduce((sum, item) => sum + item.totalPriceCents, 0),
	transactionDate = "2026-08-20",
): ExtractedReceipt {
	return {
		store: { name: storeName, address: null },
		receipt: {
			transactionDate,
			totalPaidCents,
			currency: "EUR",
			items,
		},
	};
}

async function confirm(...receipts: ExtractedReceipt[]): Promise<void> {
	await receiptsServer.persistExtractedReceipts(
		receipts.map((data) => ({ data, source })),
		USER_ID,
	);
}

async function confirmAs(
	userId: string,
	...receipts: ExtractedReceipt[]
): Promise<void> {
	await receiptsServer.persistExtractedReceipts(
		receipts.map((data) => ({ data, source })),
		userId,
	);
}

/** The subcategory each saved item landed under, in save order. */
async function savedSubcategories(): Promise<string[]> {
	const rows = await db
		.select({ subcategoryId: schema.productTypes.subcategoryId })
		.from(schema.receiptItems)
		.innerJoin(
			schema.products,
			eq(schema.receiptItems.productId, schema.products.id),
		)
		.innerJoin(
			schema.productTypes,
			eq(schema.products.productTypeId, schema.productTypes.id),
		)
		.orderBy(sql`${schema.receiptItems}.rowid`);
	return rows.map((row) => row.subcategoryId);
}

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	receiptsServer = await import("~/lib/receipts.server");
	({ db, schema } = await import("../../db"));

	await db.insert(schema.user).values([
		{ id: USER_ID, email: "one@example.com" },
		{ id: OTHER_USER_ID, email: "two@example.com" },
	]);
});

afterAll(() => {
	rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
	await db.delete(schema.receiptItems);
	await db.delete(schema.receiptExtractions);
	await db.delete(schema.receipts);
	await db.delete(schema.productAliases);
	await db.delete(schema.products);
	await db.delete(schema.productTypes);
	await db.delete(schema.subcategories);
	await db.delete(schema.categories);
	await db.delete(schema.stores);
	deleteReceiptFile.mockClear();
});

describe("subcategory canonicalisation", () => {
	it("files two spellings of one subcategory under one row", async () => {
		// Before this was fixed, the second confirm was a 500: the lookup
		// compared display names and missed, then tried to insert the id the
		// first row already held.
		await confirm(
			receipt("Loja A", [
				line({ rawName: "Alface", subcategory: "Fresh Vegetables" }),
			]),
			receipt("Loja B", [
				line({ rawName: "Cenoura", subcategory: "fresh vegetables" }),
			]),
		);

		const rows = await db.select().from(schema.subcategories);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: "PRODUCE:fresh-vegetables",
			name: "Fresh Vegetables",
		});
	});

	it("stores the canonical spelling even when no spelling of it matched", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Lasanha Congelada",
					category: "FROZEN",
					subcategory: "frozen meals & pizza",
				}),
			]),
		);

		const [row] = await db.select().from(schema.subcategories);
		expect(row.name).toBe("Frozen Meals & Pizza");
	});

	it("refuses a subcategory on no list, and writes nothing", async () => {
		await expect(
			confirm(
				receipt("Loja A", [
					line({
						rawName: "Rebucados",
						category: "PANTRY",
						subcategory: "Sweets",
					}),
				]),
			),
		).rejects.toThrow(/not a PANTRY subcategory/);

		expect(await db.select().from(schema.subcategories)).toEqual([]);
		expect(await db.select().from(schema.receipts)).toEqual([]);
	});

	it("refuses an empty subcategory rather than inventing one", async () => {
		// The list is closed and has no "Uncategorized": an item nobody placed
		// waits on review for a pick, so an empty one here is a bug upstream.
		await expect(
			confirm(
				receipt("Loja A", [
					line({ rawName: "Coisa", category: "OTHER", subcategory: "   " }),
				]),
			),
		).rejects.toThrow(/not a OTHER subcategory/);
	});

	it("refuses a name from another category's list", async () => {
		await expect(
			confirm(
				receipt("Loja A", [
					line({
						rawName: "Leite de aveia",
						category: "PANTRY",
						subcategory: "Milk & Cream",
					}),
				]),
			),
		).rejects.toThrow(/not a PANTRY subcategory/);
	});
});

describe("product type canonicalisation", () => {
	it("files two spellings of one product type under one row", async () => {
		// The same 500 as above, one level down: `"Milk"` against a stored
		// `"milk"` missed the lookup and then violated the primary key.
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Leite Mimosa",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "Whole Milk",
				}),
			]),
			receipt("Loja B", [
				line({
					rawName: "Leite Agros",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "whole milk",
				}),
			]),
		);

		const rows = await db.select().from(schema.productTypes);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: "DAIRY:milk-cream:whole-milk",
			name: "Whole Milk",
		});
	});

	it("stores a new product type without stray spaces", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Bebida de aveia",
					category: "DAIRY",
					subcategory: "Plant-Based Dairy",
					productType: "  Oat   Milk ",
				}),
			]),
		);

		const rows = await db
			.select({ id: schema.productTypes.id, name: schema.productTypes.name })
			.from(schema.productTypes);
		expect(rows).toEqual([
			{ id: "DAIRY:plant-based-dairy:oat-milk", name: "Oat Milk" },
		]);
	});

	it("files a blank product type under the line's own name", async () => {
		// Kept blank, both lines keyed to `BEVERAGES:water:` — one unnamed
		// product type for every such line in the subcategory.
		await confirm(
			receipt("Loja A", [
				line({
					rawName: " Still water ",
					category: "BEVERAGES",
					subcategory: "Water",
					productType: "",
				}),
				line({
					rawName: "Sparkling water",
					category: "BEVERAGES",
					subcategory: "Water",
					productType: "  ",
				}),
			]),
		);

		const rows = await db
			.select({ id: schema.productTypes.id, name: schema.productTypes.name })
			.from(schema.productTypes);
		expect(rows).toEqual(
			expect.arrayContaining([
				{ id: "BEVERAGES:water:still-water", name: "Still water" },
				{ id: "BEVERAGES:water:sparkling-water", name: "Sparkling water" },
			]),
		);
		expect(rows).toHaveLength(2);
	});
});

describe("known product type names", () => {
	it("groups names by their subcategory's own id", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Leite Mimosa",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "Whole Milk",
				}),
				line({
					rawName: "Iogurte Grego",
					category: "DAIRY",
					subcategory: "Yogurt",
					productType: "Greek Yogurt",
				}),
			]),
		);

		const bySubcategory =
			await receiptsServer.listProductTypeNamesBySubcategory();

		expect(bySubcategory["DAIRY:milk-cream"]).toEqual(["Whole Milk"]);
		expect(bySubcategory["DAIRY:yogurt"]).toEqual(["Greek Yogurt"]);
	});

	it("collapses two spellings of one product type into one entry", async () => {
		// Same collapse `lineTaxonomy` performs at write time — the
		// listing must reflect the one row that survives, not both spellings.
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Leite Mimosa",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "Whole Milk",
				}),
			]),
			receipt("Loja B", [
				line({
					rawName: "Leite Agros",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "whole milk",
				}),
			]),
		);

		const bySubcategory =
			await receiptsServer.listProductTypeNamesBySubcategory();

		expect(bySubcategory["DAIRY:milk-cream"]).toEqual(["Whole Milk"]);
	});

	it("leaves out a blank name left by an older save", async () => {
		// Saves no longer write one, so the unnamed row is seeded directly.
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Café Delta",
					category: "BEVERAGES",
					subcategory: "Coffee & Tea",
					productType: "Coffee",
				}),
			]),
		);
		await db.insert(schema.productTypes).values({
			id: "BEVERAGES:coffee-tea:",
			name: "",
			subcategoryId: "BEVERAGES:coffee-tea",
		});

		const bySubcategory =
			await receiptsServer.listProductTypeNamesBySubcategory();

		expect(bySubcategory["BEVERAGES:coffee-tea"]).toEqual(["Coffee"]);
	});

	it("offers only one account's own names when asked to, as the demo does", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "Maçã", productType: "Apple" })]),
		);
		await confirmAs(
			OTHER_USER_ID,
			receipt("Loja A", [line({ rawName: "Pera", productType: "Pear" })]),
		);

		const all = await receiptsServer.listProductTypeNamesBySubcategory();
		expect(all["PRODUCE:fresh-fruit"].sort()).toEqual(["Apple", "Pear"]);
		const own = await receiptsServer.listProductTypeNamesBySubcategory(USER_ID);
		expect(own).toEqual({ "PRODUCE:fresh-fruit": ["Apple"] });

		const pear = "PRODUCE:fresh-fruit:pear";
		expect(await receiptsServer.getProductTypeName(pear)).toBe("Pear");
		expect(await receiptsServer.getProductTypeName(pear, USER_ID)).toBeNull();
	});
});

describe("product resolution", () => {
	it("collapses two spellings of one product onto one product row", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "Pêssego Amarelo 500 g" })]),
			receipt("Loja A", [line({ rawName: "PESSEGO-AMARELO 0,5KG" })]),
		);

		const products = await db.select().from(schema.products);
		expect(products).toHaveLength(1);
		// The first sighting's own wording is what is kept for display.
		expect(products[0].rawName).toBe("Pêssego Amarelo 500 g");

		const items = await db.select().from(schema.receiptItems);
		expect(items).toHaveLength(2);
		expect(new Set(items.map((item) => item.productId))).toEqual(
			new Set([products[0].id]),
		);
	});

	it("collapses across stores, since a learned alias is global", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "TOMATE CHUCHA 500 G" })]),
			receipt("Loja B", [line({ rawName: "Tomate Chucha 0,5 kg" })]),
		);

		expect(await db.select().from(schema.products)).toHaveLength(1);
		expect(await db.select().from(schema.stores)).toHaveLength(2);
	});

	it("keeps two pack sizes of one product apart", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "CAFE MARCA 250 G" }),
				line({ rawName: "CAFE MARCA 1 KG" }),
			]),
		);

		expect(await db.select().from(schema.products)).toHaveLength(2);
	});

	it("writes exactly one global alias per normalised name", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "MIRTILO 500 G" })]),
			receipt("Loja A", [line({ rawName: "Mirtilo 0,5kg" })]),
		);

		const aliases = await db.select().from(schema.productAliases);
		expect(aliases).toHaveLength(1);
		expect(aliases[0]).toMatchObject({
			normalizedName: "MIRTILO 500000MG",
			storeId: null,
		});
	});

	it("prefers a store-scoped alias over the global one", async () => {
		// Nothing writes a store-scoped row yet — a correction or a merge
		// will — so this builds the override by hand and checks the lookup
		// honours it, which is the whole reason the column exists.
		await confirm(
			receipt("Loja A", [line({ rawName: "PERA ROCHA" })]),
			receipt("Loja B", [line({ rawName: "MACA GALA" })]),
		);

		const products = await db.select().from(schema.products);
		const pera = products.find((p) => p.rawName === "PERA ROCHA");
		const maca = products.find((p) => p.rawName === "MACA GALA");
		const [lojaB] = await db
			.select()
			.from(schema.stores)
			.where(eq(schema.stores.name, "LOJA B"));

		await db.insert(schema.productAliases).values({
			id: "alias-scoped",
			normalizedName: "PERA ROCHA",
			storeId: lojaB.id,
			productId: maca?.id ?? "",
		});

		// At Loja B the override wins; at Loja A the global row still does.
		await confirm(
			receipt("Loja B", [line({ rawName: "Pera Rocha" })]),
			receipt("Loja A", [line({ rawName: "Pera Rocha" })]),
		);

		const items = await db
			.select({
				productId: schema.receiptItems.productId,
				storeId: schema.receipts.storeId,
			})
			.from(schema.receiptItems)
			.innerJoin(
				schema.receipts,
				eq(schema.receiptItems.receiptId, schema.receipts.id),
			);

		const atLojaB = items.filter((item) => item.storeId === lojaB.id);
		expect(atLojaB.every((item) => item.productId === maca?.id)).toBe(true);

		const atLojaA = items.filter((item) => item.storeId !== lojaB.id);
		expect(atLojaA.every((item) => item.productId === pera?.id)).toBe(true);

		// No third product was created for either sighting.
		expect(await db.select().from(schema.products)).toHaveLength(2);
	});

	it("keeps genuinely different names apart", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "MIRTILO 500 G" }),
				line({ rawName: "MIRTILOS" }),
				line({ rawName: "AMORA 250g" }),
			]),
		);

		expect(await db.select().from(schema.products)).toHaveLength(3);
	});

	it("saves a later line under its own classification when it disagrees with the alias", async () => {
		// A category picked on review used to be replaced by whatever the
		// alias learned first. Now the pick is what is saved.
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "BANANA KG",
					category: "PRODUCE",
					subcategory: "Fresh Fruit",
					productType: "Banana",
				}),
			]),
			receipt("Loja A", [
				line({
					rawName: "Banana",
					category: "OTHER",
					subcategory: "Other Food",
					productType: "Plantain",
				}),
			]),
		);

		expect(await savedSubcategories()).toEqual([
			"PRODUCE:fresh-fruit",
			"OTHER:other-food",
		]);

		// The fix is this account's own alias; the global one is untouched.
		const products = await db.select().from(schema.products);
		const plantain = products.find((p) => p.rawName === "Banana");
		const aliases = await db
			.select()
			.from(schema.productAliases)
			.orderBy(schema.productAliases.userId);
		expect(aliases).toHaveLength(2);
		expect(aliases[0]).toMatchObject({ userId: null, storeId: null });
		expect(aliases[0].productId).not.toBe(plantain?.id);
		expect(aliases[1]).toMatchObject({
			userId: USER_ID,
			storeId: null,
			productId: plantain?.id,
		});
	});

	it("lands a line that agrees with its alias on the alias's product, writing no taxonomy", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "BANANA KG" })]),
			receipt("Loja A", [line({ rawName: "Banana" })]),
		);

		const products = await db.select().from(schema.products);
		expect(products).toHaveLength(1);
		expect(products[0].rawName).toBe("BANANA KG");
		expect(await db.select().from(schema.productAliases)).toHaveLength(1);
	});

	it("follows your own fix on your next scan, ahead of the global alias", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "Chucha" })]),
			// The fix: same spelling, filed somewhere else.
			receipt("Loja A", [
				line({
					rawName: "CHUCHA",
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
					productType: "Chayote",
				}),
			]),
			// The next scan agrees with the fix, and lands on the fixed product.
			receipt("Loja A", [
				line({
					rawName: "chucha",
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
					productType: "Chayote",
				}),
			]),
		);

		expect(await savedSubcategories()).toEqual([
			"PRODUCE:fresh-fruit",
			"PRODUCE:fresh-vegetables",
			"PRODUCE:fresh-vegetables",
		]);
		expect(await db.select().from(schema.products)).toHaveLength(2);

		const prefilled = await receiptsServer.withLearnedClassifications(
			receipt("Loja A", [line({ rawName: "Chucha" })]),
			USER_ID,
		);
		expect(prefilled.receipt.items[0]).toMatchObject({
			category: "PRODUCE",
			subcategory: "Fresh Vegetables",
			productType: "Chayote",
		});
	});

	it("re-points your own alias when you fix the same spelling again", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "Chucha" })]),
			receipt("Loja A", [
				line({
					rawName: "Chucha",
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
					productType: "Chayote",
				}),
			]),
			// Back to what the global alias says: lands on its product again.
			receipt("Loja A", [line({ rawName: "Chucha" })]),
		);

		const products = await db.select().from(schema.products);
		expect(products).toHaveLength(2);
		const aliases = await db.select().from(schema.productAliases);
		expect(aliases).toHaveLength(2);
		const global = aliases.find((alias) => alias.userId === null);
		const own = aliases.find((alias) => alias.userId === USER_ID);
		expect(own?.productId).toBe(global?.productId);
	});

	it("keeps your fix out of another account's scans", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "Chucha" })]),
			receipt("Loja A", [
				line({
					rawName: "Chucha",
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
					productType: "Chayote",
				}),
			]),
		);

		// The other account's review opens on the global answer...
		const prefilled = await receiptsServer.withLearnedClassifications(
			receipt("Loja A", [line({ rawName: "CHUCHA" })]),
			OTHER_USER_ID,
		);
		expect(prefilled.receipt.items[0]).toMatchObject({
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
			productType: "Banana",
		});

		// ...and saving it lands on the global product, writing no alias.
		await confirmAs(OTHER_USER_ID, prefilled);
		const [globalAlias] = await db
			.select()
			.from(schema.productAliases)
			.where(sql`${schema.productAliases.userId} is null`);
		const items = await db
			.select({ productId: schema.receiptItems.productId })
			.from(schema.receiptItems)
			.innerJoin(
				schema.receipts,
				eq(schema.receiptItems.receiptId, schema.receipts.id),
			)
			.where(eq(schema.receipts.userId, OTHER_USER_ID));
		expect(items.map((item) => item.productId)).toEqual([
			globalAlias.productId,
		]);
		expect(await db.select().from(schema.productAliases)).toHaveLength(2);
	});

	it("prefers your own alias over a store-scoped one", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "PERA ROCHA" })]),
			receipt("Loja A", [
				line({
					rawName: "PERA ROCHA",
					category: "OTHER",
					subcategory: "Other Food",
					productType: "Pear Drink",
				}),
			]),
		);
		const products = await db.select().from(schema.products);
		const [lojaA] = await db.select().from(schema.stores);
		const shared = products.find((p) => !p.productTypeId.startsWith("OTHER"));
		await db.insert(schema.productAliases).values({
			id: "alias-scoped",
			normalizedName: "PERA ROCHA",
			storeId: lojaA.id,
			productId: shared?.id ?? "",
		});

		const prefilled = await receiptsServer.withLearnedClassifications(
			receipt("Loja A", [line({ rawName: "Pera Rocha" })]),
			USER_ID,
		);
		expect(prefilled.receipt.items[0]).toMatchObject({
			category: "OTHER",
			subcategory: "Other Food",
		});
	});

	it("does not collapse unnameable lines onto one product", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "---", productType: "Unknown" }),
				line({ rawName: "***", productType: "Unknown" }),
			]),
		);

		expect(await db.select().from(schema.products)).toHaveLength(2);
		expect(await db.select().from(schema.productAliases)).toHaveLength(0);
	});

	it("resolves a repeated name within one receipt onto its first line", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "BANANA KG" }),
				line({ rawName: "Banana" }),
			]),
		);

		const products = await db.select().from(schema.products);
		expect(products).toHaveLength(1);
		const items = await db.select().from(schema.receiptItems);
		expect(items.map((item) => item.productId)).toEqual([
			products[0].id,
			products[0].id,
		]);
	});

	it("keeps a repeated name's second line under its own classification when the two differ", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "BANANA KG" }),
				line({
					rawName: "Banana",
					category: "OTHER",
					subcategory: "Other Food",
					productType: "Plantain",
				}),
			]),
		);

		expect(await savedSubcategories()).toEqual([
			"PRODUCE:fresh-fruit",
			"OTHER:other-food",
		]);
		expect(await db.select().from(schema.productAliases)).toHaveLength(2);
	});

	it("keeps its own classification when a concurrent save teaches the name after the lookup", async () => {
		// The alias read and the write batch are a round trip apart. Another
		// save teaching the same name in that gap keeps its global alias, and
		// this line is still saved as it arrived.
		await confirm(receipt("Loja A", [line({ rawName: "KIWI GOLD" })]));
		const [winner] = await db.select().from(schema.products);
		await db.delete(schema.productAliases);

		const batch = db.batch.bind(db);
		const spy = vi
			.spyOn(db, "batch")
			.mockImplementationOnce(async (queries) => {
				await db.insert(schema.productAliases).values({
					id: "alias-concurrent",
					normalizedName: "KIWI GOLD",
					storeId: null,
					productId: winner.id,
				});
				return batch(queries);
			});
		try {
			await confirm(
				receipt("Loja A", [
					line({
						rawName: "Kiwi Gold",
						category: "OTHER",
						subcategory: "Other Food",
						productType: "Kiwi Sweets",
					}),
				]),
			);
		} finally {
			spy.mockRestore();
		}

		expect(await savedSubcategories()).toEqual([
			"PRODUCE:fresh-fruit",
			"OTHER:other-food",
		]);
		const aliases = await db.select().from(schema.productAliases);
		expect(aliases).toEqual([
			expect.objectContaining({ id: "alias-concurrent", productId: winner.id }),
		]);
	});

	it("stays correct when the same receipt is confirmed twice", async () => {
		const only = receipt("Loja A", [line({ rawName: "PERA ROCHA 1KG" })]);

		await confirm(only);
		await confirm(only);

		expect(await db.select().from(schema.products)).toHaveLength(1);
		expect(await db.select().from(schema.productAliases)).toHaveLength(1);
		// A repeated confirm is a duplicate receipt, not a merged one.
		expect(await db.select().from(schema.receipts)).toHaveLength(2);
		expect(await db.select().from(schema.receiptItems)).toHaveLength(2);
	});
});

describe("withLearnedClassifications", () => {
	it("leaves a line with no alias as the model read it", async () => {
		const extracted = receipt("Loja A", [
			line({ rawName: "Nunca Visto", productType: "Mystery Fruit" }),
		]);
		expect(
			await receiptsServer.withLearnedClassifications(extracted, USER_ID),
		).toEqual(extracted);
	});

	it("fills in the alias's classification and moves the food flag with it", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Esponja",
					category: "OTHER",
					subcategory: "Not Food",
					productType: "Sponge",
					pantryRelevant: false,
				}),
			]),
		);

		const prefilled = await receiptsServer.withLearnedClassifications(
			receipt("Loja B", [line({ rawName: "ESPONJA" })]),
			USER_ID,
		);
		expect(prefilled.receipt.items[0]).toMatchObject({
			rawName: "ESPONJA",
			category: "OTHER",
			subcategory: "Not Food",
			productType: "Sponge",
			pantryRelevant: false,
		});
	});

	it("uses a store's own alias only at that store", async () => {
		await confirm(
			receipt("Loja A", [line({ rawName: "PERA ROCHA" })]),
			receipt("Loja B", [
				line({
					rawName: "MACA GALA",
					category: "SNACKS",
					subcategory: "Nuts & Dried Fruit",
					productType: "Dried Apple",
				}),
			]),
		);
		const products = await db.select().from(schema.products);
		const maca = products.find((p) => p.rawName === "MACA GALA");
		const [lojaB] = await db
			.select()
			.from(schema.stores)
			.where(eq(schema.stores.name, "LOJA B"));
		await db.insert(schema.productAliases).values({
			id: "alias-scoped",
			normalizedName: "PERA ROCHA",
			storeId: lojaB.id,
			productId: maca?.id ?? "",
		});

		const atB = await receiptsServer.withLearnedClassifications(
			receipt("Loja B", [line({ rawName: "Pera Rocha" })]),
			USER_ID,
		);
		const atA = await receiptsServer.withLearnedClassifications(
			receipt("Loja A", [line({ rawName: "Pera Rocha" })]),
			USER_ID,
		);
		expect(atB.receipt.items[0].subcategory).toBe("Nuts & Dried Fruit");
		expect(atA.receipt.items[0].subcategory).toBe("Fresh Fruit");
	});
});

describe("the per-line food flag", () => {
	it("stores each line's food flag as sent", async () => {
		await confirm(
			receipt("Lidl", [
				line({ rawName: "Banana", totalPriceCents: 300 }),
				line({
					rawName: "Detergent",
					category: "OTHER",
					subcategory: "Not Food",
					productType: "Washing-up liquid",
					totalPriceCents: 200,
					pantryRelevant: false,
				}),
			]),
		);

		const items = await db
			.select()
			.from(schema.receiptItems)
			.orderBy(schema.receiptItems.totalPriceCents);
		expect(items.map((i) => i.pantryRelevant)).toEqual([false, true]);
	});

	it("defaults a line that carries no flag to food", async () => {
		// The review payload is client JSON: an older tab still holding the
		// pre-flag draft shape must not have its line silently dropped out of
		// every food insight.
		const { pantryRelevant: _flag, ...legacyLine } = line({
			rawName: "Banana",
		});
		const legacy: LegacyExtracted = {
			store: { name: "Old Tab", address: null },
			receipt: {
				transactionDate: "2026-08-20",
				totalPaidCents: 100,
				currency: "EUR",
				items: [legacyLine],
			},
		};
		// The one cast, at the boundary the production code casts at too:
		// `upload.review.tsx` does `JSON.parse(payload) as ExtractedReceipt`
		// over whatever the browser sent. `LegacyExtracted` above states in
		// types exactly which field is missing, rather than erasing it.
		await confirm(legacy as ExtractedReceipt);

		const [item] = await db.select().from(schema.receiptItems);
		expect(item.pantryRelevant).toBe(true);
	});

	it("keeps a non-food line out of the food-only aggregates but in its receipt", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Banana",
					subcategory: "Fresh Fruit",
					totalPriceCents: 300,
				}),
				line({
					rawName: "Sweater",
					category: "OTHER",
					subcategory: "Not Food",
					productType: "Sweater",
					totalPriceCents: 1999,
					pantryRelevant: false,
				}),
			]),
		);

		// The sweater is a real purchase at a real price and stays on the
		// receipt; it is simply left out of the food-only readings.
		expect(await db.select().from(schema.receiptItems)).toHaveLength(2);

		const foodOnly =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ pantryOnly: true },
			);
		expect(foodOnly.map((row) => row.subcategoryName)).toEqual(["Fresh Fruit"]);
	});

	it("filters the subcategory breakdown only when asked", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Toilet paper",
					category: "OTHER",
					subcategory: "Not Food",
					productType: "Toilet paper",
					totalPriceCents: 1200,
					pantryRelevant: false,
				}),
			]),
		);

		// The Subcategories tab is a spend breakdown and shows everything, so
		// it keeps adding up to the Total spent stat beside it...
		const all = await receiptsServer.getSpendingsBySubcategoryForUserInRange(
			USER_ID,
			undefined,
			undefined,
		);
		expect(all.map((row) => row.totalCents)).toEqual([1200]);

		// ...while a food-only reading leaves the flagged non-food line out.
		const foodOnly =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ pantryOnly: true },
			);
		expect(foodOnly).toEqual([]);
	});
});

describe("dashboard breakdowns", () => {
	it("counts distinct subcategories and products per category", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fresh Fruit",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Maçã",
					subcategory: "Fresh Fruit",
					totalPriceCents: 120,
				}),
				line({
					rawName: "Alface",
					subcategory: "Fresh Herbs",
					totalPriceCents: 90,
				}),
			]),
		);

		const [produce] =
			await receiptsServer.getSpendingsByCategoryForUserInRange(USER_ID);
		expect(produce).toMatchObject({
			categoryId: "PRODUCE",
			totalCents: 360,
			subcategoryCount: 2,
		});

		const [fruits, salad] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PRODUCE" },
			);
		expect(fruits).toMatchObject({
			subcategoryName: "Fresh Fruit",
			totalCents: 270,
			productCount: 2,
		});
		expect(salad).toMatchObject({
			subcategoryName: "Fresh Herbs",
			totalCents: 90,
			productCount: 1,
		});
	});

	it("scopes the subcategory breakdown to its parent category", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fresh Fruit",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Milk",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "Milk",
					totalPriceCents: 200,
				}),
			]),
		);

		const produceSubs =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PRODUCE" },
			);
		expect(produceSubs.map((r) => r.subcategoryName)).toEqual(["Fresh Fruit"]);

		const dairySubs =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "DAIRY" },
			);
		expect(dairySubs.map((r) => r.subcategoryName)).toEqual(["Milk & Cream"]);
	});

	it("scopes the product breakdown to its parent subcategory", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fresh Fruit",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Alface",
					subcategory: "Fresh Herbs",
					totalPriceCents: 90,
				}),
			]),
		);

		const [fruits] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PRODUCE" },
			);

		const products = await receiptsServer.getSpendingsByProductForUserInRange(
			USER_ID,
			undefined,
			undefined,
			{ subcategoryId: fruits.subcategoryId },
		);
		expect(products.map((p) => p.name)).toEqual(["Banana"]);
	});

	it("merges a product printed differently across stores into its product type", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "BANANA",
					productType: "Bananas",
					totalPriceCents: 300,
				}),
				line({
					rawName: "BANANA",
					productType: "Bananas",
					totalPriceCents: 150,
				}),
			]),
			receipt("Pingo Doce", [
				line({
					rawName: "Banana kg",
					productType: "bananas",
					totalPriceCents: 200,
				}),
				line({
					rawName: "Maçã Gala",
					productType: "Apples",
					totalPriceCents: 250,
				}),
			]),
		);

		const [fruits] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PRODUCE" },
			);
		const rows = await receiptsServer.getSpendingsByProductForUserInRange(
			USER_ID,
			undefined,
			undefined,
			{ subcategoryId: fruits.subcategoryId },
		);

		expect(
			[...rows].sort((a, b) => a.name.localeCompare(b.name)),
		).toMatchObject([
			{ name: "Apples", purchaseCount: 1, totalCents: 250 },
			{ name: "Bananas", purchaseCount: 3, totalCents: 650 },
		]);
	});

	it("groups products across several subcategories in one call", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fresh Fruit",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Alface",
					subcategory: "Fresh Herbs",
					productType: "Lettuce",
					totalPriceCents: 90,
				}),
				line({
					rawName: "Milk",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					productType: "Milk",
					totalPriceCents: 200,
				}),
			]),
		);

		const [fruits, herbs] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PRODUCE" },
			);

		// Milk's subcategory is deliberately left out of the request — the
		// grouped query should return only the two asked for, not every
		// subcategory the user has spend in.
		const rows =
			await receiptsServer.getSpendingsByProductForUserInSubcategories(
				USER_ID,
				undefined,
				undefined,
				{ subcategoryIds: [fruits.subcategoryId, herbs.subcategoryId] },
			);

		expect(
			rows
				.map((row) => ({
					name: row.name,
					totalCents: row.totalCents,
					subcategoryId: row.subcategoryId,
				}))
				.sort((a, b) => a.name.localeCompare(b.name)),
		).toEqual([
			{ name: "Banana", totalCents: 150, subcategoryId: fruits.subcategoryId },
			{ name: "Lettuce", totalCents: 90, subcategoryId: herbs.subcategoryId },
		]);
	});
});

describe("finding the receipt a duplicate file matches", () => {
	it("returns undefined when no receipt came from this file", async () => {
		await expect(
			receiptsServer.findReceiptBySourcePublicId(USER_ID, source.publicId),
		).resolves.toBeUndefined();
	});

	it("returns enough to say which receipt it was", async () => {
		await confirm(
			receipt("Continente", [
				line({ rawName: "Banana", totalPriceCents: 150 }),
			]),
		);

		await expect(
			receiptsServer.findReceiptBySourcePublicId(USER_ID, source.publicId),
		).resolves.toMatchObject({
			transactionDate: new Date("2026-08-20"),
			totalPaidCents: 150,
			currency: "EUR",
			store: { name: "CONTINENTE" },
		});
	});

	it("stays scoped to the receipt's own user", async () => {
		await confirm(
			receipt("Continente", [
				line({ rawName: "Banana", totalPriceCents: 150 }),
			]),
		);

		await expect(
			receiptsServer.findReceiptBySourcePublicId(
				"someone-else",
				source.publicId,
			),
		).resolves.toBeUndefined();
	});
});

describe("flagging a receipt that looks already saved", () => {
	const saved = {
		storeName: "Continente",
		transactionDate: new Date("2026-08-20"),
		totalPaidCents: 4210,
		currency: "EUR",
	};

	async function saveOne(): Promise<void> {
		await confirm(
			receipt(
				"Continente",
				[line({ rawName: "Banana", totalPriceCents: 4210 })],
				4210,
			),
		);
	}

	it("matches the same shop, total and currency a few days apart", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				transactionDate: new Date("2026-08-22"),
			}),
		).resolves.toMatchObject({
			store: "CONTINENTE",
			totalPaidCents: 4210,
			currency: "EUR",
		});
	});

	it("matches on the exact day too", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, saved),
		).resolves.toBeDefined();
	});

	it("does not match once the dates are more than three days apart", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				transactionDate: new Date("2026-08-24"),
			}),
		).resolves.toBeUndefined();
	});

	it("does not match a different total", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				totalPaidCents: 4200,
			}),
		).resolves.toBeUndefined();
	});

	it("bails on a date that will not parse rather than binding NaN", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				transactionDate: new Date("0309-26-09T19:08:39"),
			}),
		).resolves.toBeUndefined();
	});

	it("does not match a different currency", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				currency: "USD",
			}),
		).resolves.toBeUndefined();
	});

	it("does not match a different shop", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				storeName: "Pingo Doce",
			}),
		).resolves.toBeUndefined();
	});

	it("stays scoped to the receipt's own user", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt("someone-else", saved),
		).resolves.toBeUndefined();
	});

	it("matches despite a difference in store-name casing", async () => {
		// Simulates a row written before store names were canonicalised to
		// uppercase at write time (`resolveStore`'s `canonicalStoreName`) —
		// `normalizeStoreName`'s case fold is what still catches it here.
		await saveOne();
		await db
			.update(schema.stores)
			.set({ name: "Continente" })
			.where(eq(schema.stores.name, "CONTINENTE"));

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				storeName: "CONTINENTE",
			}),
		).resolves.toMatchObject({ store: "Continente" });
	});

	it("matches despite surrounding whitespace on the store name", async () => {
		await saveOne();

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				storeName: "  Continente ",
			}),
		).resolves.toMatchObject({ store: "CONTINENTE" });
	});

	it("matches across an accented-letter case difference", async () => {
		// The header prints "MINIPREÇO"; the model title-cased it to "Minipreço"
		// on the re-scan. SQLite's `lower()` cannot fold the "Ç", so the match
		// happens in JS via `normalizeStoreName`.
		await confirm(
			receipt(
				"MINIPREÇO",
				[line({ rawName: "Pão", totalPriceCents: 4210 })],
				4210,
			),
		);

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				storeName: "Minipreço",
			}),
		).resolves.toMatchObject({ store: "MINIPREÇO" });
	});

	it("still misses genuine chain-name drift like a branch suffix", async () => {
		// The boundary the fold does not cross: "Pingo Doce" and
		// "Pingo Doce - Loja 421" stay distinct here — folding those onto one
		// chain is `chainOf`'s job, not this check's.
		await confirm(
			receipt(
				"Pingo Doce - Loja 421",
				[line({ rawName: "Pão", totalPriceCents: 4210 })],
				4210,
			),
		);

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, {
				...saved,
				storeName: "Pingo Doce",
			}),
		).resolves.toBeUndefined();
	});

	it("folds two address variants of one shop onto its name", async () => {
		const base = receipt(
			"Continente",
			[line({ rawName: "Banana", totalPriceCents: 4210 })],
			4210,
		);
		await confirm({
			...base,
			store: { name: "Continente", address: "Rua das Flores 1" },
		});

		await expect(
			receiptsServer.findPossibleDuplicateReceipt(USER_ID, saved),
		).resolves.toMatchObject({ store: "CONTINENTE" });
	});
});

describe("persisting an extracted receipt", () => {
	/** Counts the requests `run` sends to the database — each one a network round trip against Turso. */
	async function countRequests(run: () => Promise<unknown>) {
		const execute = vi.spyOn(db.$client, "execute");
		const batch = vi.spyOn(db.$client, "batch");
		try {
			await run();
			return {
				reads: execute.mock.calls.length,
				batches: batch.mock.calls.length,
			};
		} finally {
			execute.mockRestore();
			batch.mockRestore();
		}
	}

	it("costs the same round trips however many lines a receipt has", async () => {
		const lines = (prefix: string, count: number) =>
			Array.from({ length: count }, (_, index) =>
				line({
					rawName: `${prefix} ${index}`,
					productType: `${prefix} ${index}`,
				}),
			);

		// One read for the store, one for the lines' aliases, then one batch —
		// for a single line and for twenty-five, new names or known ones.
		const expected = { reads: 2, batches: 1 };
		expect(
			await countRequests(() => confirm(receipt("Loja A", lines("PERA", 1)))),
		).toEqual(expected);
		expect(
			await countRequests(() => confirm(receipt("Loja A", lines("MACA", 25)))),
		).toEqual(expected);
		expect(
			await countRequests(() => confirm(receipt("Loja A", lines("MACA", 25)))),
		).toEqual(expected);

		expect(await db.select().from(schema.products)).toHaveLength(26);
		expect(await db.select().from(schema.receiptItems)).toHaveLength(51);
	});

	it("keeps the printed order of a receipt's lines", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "UVA" }),
				line({ rawName: "---" }),
				line({ rawName: "AMEIXA" }),
			]),
		);
		const [row] = await db.select().from(schema.receipts);
		const detail = await receiptsServer.getReceiptForUser(USER_ID, row.id);
		expect(detail?.items.map((item) => item.rawName)).toEqual([
			"UVA",
			"---",
			"AMEIXA",
		]);
	});

	it("reuses one store row across a difference in name casing", async () => {
		await confirm(
			receipt("MERCADONA", [line({ rawName: "Banana", totalPriceCents: 150 })]),
			receipt("Mercadona", [line({ rawName: "Apple", totalPriceCents: 200 })]),
		);

		const rows = await db.select().from(schema.stores);
		expect(rows).toHaveLength(1);
		expect(rows[0].name).toBe("MERCADONA");
	});

	it("reuses one store row across an accent difference", async () => {
		await confirm(
			receipt("MINIPREÇO", [line({ rawName: "Pão", totalPriceCents: 150 })]),
			receipt("Minipreço", [line({ rawName: "Leite", totalPriceCents: 200 })]),
		);

		const rows = await db.select().from(schema.stores);
		expect(rows).toHaveLength(1);
		expect(rows[0].name).toBe("MINIPREÇO");
	});

	it("trims whitespace off a store name before storing it", async () => {
		await confirm(
			receipt("  Pingo Doce  ", [
				line({ rawName: "Banana", totalPriceCents: 150 }),
			]),
		);

		const [row] = await db.select().from(schema.stores);
		expect(row.name).toBe("PINGO DOCE");
	});

	it("does not fold two receipts under one blank store name", async () => {
		// `normalizeStoreName` reduces an all-punctuation name to "", which must
		// not match another empty key — a stray extra row beats merging unrelated
		// shops.
		await confirm(
			receipt("  ", [line({ rawName: "Banana", totalPriceCents: 150 })]),
			receipt("--", [line({ rawName: "Apple", totalPriceCents: 200 })]),
		);

		expect(await db.select().from(schema.stores)).toHaveLength(2);
	});

	it("refuses a transaction date that will not parse", async () => {
		await expect(
			confirm(
				receipt(
					"Continente",
					[line({ rawName: "Banana", totalPriceCents: 150 })],
					150,
					"0309-26-09T19:08:39",
				),
			),
		).rejects.toThrow(/unparseable transaction date/);
	});

	it("refuses a transaction date whose year could not be a receipt's", async () => {
		// The review action turns this away with a message the user can act on.
		// This is the floor under any caller that never goes through review: a
		// row like it would be the earliest receipt on record and would anchor
		// the dashboard's "All time" and "By month" windows to the year 309.
		await expect(
			confirm(
				receipt(
					"Continente",
					[line({ rawName: "Banana", totalPriceCents: 150 })],
					150,
					"0309-03-26T19:08:39",
				),
			),
		).rejects.toThrow(/outside 2000/);
	});
});

describe("getTotalsForUserInRange", () => {
	it("counts line items across receipts, not just receipts", async () => {
		await confirm(
			receipt("Continente", [
				line({ rawName: "Banana", totalPriceCents: 150 }),
				line({ rawName: "Apple", totalPriceCents: 200 }),
			]),
		);

		const totals = await receiptsServer.getTotalsForUserInRange(USER_ID);
		expect(totals).toEqual({
			totalSpentCents: 350,
			receiptCount: 1,
			itemCount: 2,
		});
	});

	it("returns zeroes for a user with no receipts", async () => {
		await expect(
			receiptsServer.getTotalsForUserInRange("someone-else"),
		).resolves.toEqual({ totalSpentCents: 0, receiptCount: 0, itemCount: 0 });
	});
});

describe("getSpendingByStoreForUserInRange", () => {
	it("groups paid totals by store name and folds two addresses of one name", async () => {
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: {
						store: { name: "Lidl", address: "Rua A" },
						receipt: {
							transactionDate: "2026-08-20",
							totalPaidCents: 1200,
							currency: "EUR",
							items: [line({ rawName: "Banana", totalPriceCents: 1200 })],
						},
					},
					source,
				},
				{
					data: {
						store: { name: "Lidl", address: "Rua B" },
						receipt: {
							transactionDate: "2026-08-21",
							totalPaidCents: 800,
							currency: "EUR",
							items: [line({ rawName: "Apple", totalPriceCents: 800 })],
						},
					},
					source,
				},
				{
					data: receipt("Continente", [
						line({ rawName: "Milk", totalPriceCents: 500 }),
					]),
					source,
				},
			],
			USER_ID,
		);

		const rows = await receiptsServer.getSpendingByStoreForUserInRange(USER_ID);
		expect(
			[...rows].sort((a, b) => a.storeName.localeCompare(b.storeName)),
		).toEqual([
			{
				storeName: "CONTINENTE",
				storeAddress: null,
				totalCents: 500,
				receiptCount: 1,
			},
			{
				storeName: "LIDL",
				storeAddress: "Rua A",
				totalCents: 1200,
				receiptCount: 1,
			},
			{
				storeName: "LIDL",
				storeAddress: "Rua B",
				totalCents: 800,
				receiptCount: 1,
			},
		]);
		// Sums the same column as the totals stat, so the two reconcile.
		const totals = await receiptsServer.getTotalsForUserInRange(USER_ID);
		expect(rows.reduce((sum, r) => sum + r.totalCents, 0)).toBe(
			totals.totalSpentCents,
		);
	});

	it("returns nothing for a user with no receipts in range", async () => {
		await confirm(
			receipt("Continente", [line({ rawName: "Milk", totalPriceCents: 500 })]),
		);
		await expect(
			receiptsServer.getSpendingByStoreForUserInRange(
				USER_ID,
				new Date("2020-01-01"),
				new Date("2020-12-31"),
			),
		).resolves.toEqual([]);
	});
});

describe("getTypedPackSizesForUser", () => {
	it("returns this account's typed and cleared sizes, newest purchase first", async () => {
		const at = (transactionDate: string, packSize?: string) => {
			const bought = receipt("Lidl", [
				line({ rawName: "MASSA ESPIRAIS", packSize }),
			]);
			bought.receipt.transactionDate = transactionDate;
			return bought;
		};
		// Saved out of order: what counts is when each was bought.
		await confirm(at("2026-03-02T12:00:00.000Z", "450 g"));
		await confirm(at("2026-01-02T12:00:00.000Z", "500 g"));
		await confirm(at("2026-02-02T12:00:00.000Z"));

		const sizes = await receiptsServer.getTypedPackSizesForUser(USER_ID);
		expect(sizes.map((row) => row.packSize)).toEqual(["450 g", "500 g"]);
		expect(sizes[0]).toMatchObject({ productName: "MASSA ESPIRAIS" });
		expect(
			await receiptsServer.getTypedPackSizesForUser("someone-else"),
		).toEqual([]);
	});
});

describe("getPriceHistoryPurchasesForUser", () => {
	it("excludes a kg line with no printed weight, but keeps a pieces line with no printed count", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Tomate",
					productType: "Tomato",
					unit: "kg",
					quantity: null,
					totalPriceCents: 150,
				}),
				line({
					rawName: "Iogurte",
					productType: "Yoghurt",
					unit: "pieces",
					quantity: null,
					totalPriceCents: 89,
				}),
			]),
		);

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases.map((r) => r.productName)).toEqual(["Iogurte"]);
		expect(purchases[0]).toMatchObject({ unit: "pieces", quantity: 1 });
		expect(omittedForNoPrintedAmount.size).toBe(1);
		expect([...omittedForNoPrintedAmount.values()]).toEqual([1]);
	});

	it("excludes and counts an l line with no printed volume, the way it does kg", async () => {
		await confirm(
			receipt("Galp", [
				line({
					rawName: "Gasoleo",
					productType: "Diesel",
					unit: "l",
					quantity: null,
					totalPriceCents: 4200,
				}),
			]),
		);

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toEqual([]);
		expect([...omittedForNoPrintedAmount.values()]).toEqual([1]);
	});

	it("leaves out packs sold as 1 kg at changing prices, uncounted", async () => {
		for (const [day, cents] of [
			["2026-01-10", 542],
			["2026-02-10", 621],
		] as const) {
			const bought = receipt("Froiz", [
				line({
					rawName: "Bife peru emb. kg",
					productType: "Turkey steak",
					unit: "kg",
					quantity: 1,
					unitPriceCents: cents,
					grossPriceCents: cents,
					totalPriceCents: cents,
				}),
				line({
					rawName: "Cenoura kg",
					productType: "Carrot",
					unit: "kg",
					quantity: 1,
					unitPriceCents: 119,
					grossPriceCents: 119,
					totalPriceCents: 119,
				}),
			]);
			bought.receipt.transactionDate = `${day}T12:00:00.000Z`;
			await confirm(bought);
		}

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases.map((p) => [p.productName, p.unit, p.quantity])).toEqual([
			["Cenoura kg", "kg", 1],
			["Cenoura kg", "kg", 1],
		]);
		expect(omittedForNoPrintedAmount.size).toBe(0);
	});

	it("leaves a negative line out of price history, uncounted", async () => {
		await confirm(
			receipt("Pingo Doce", [
				line({
					rawName: "Agua",
					productType: "Water",
					totalPriceCents: 60,
				}),
				line({
					rawName: "Vale Reembolso Depositos",
					productType: "Deposit",
					unitPriceCents: -10,
					grossPriceCents: -10,
					totalPriceCents: -10,
				}),
			]),
		);

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases.map((r) => r.productName)).toEqual(["Agua"]);
		expect(omittedForNoPrintedAmount.size).toBe(0);
	});

	it("counts purchases omitted for an unprinted weight, per product", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Tomate",
					productType: "Tomato",
					unit: "kg",
					quantity: null,
					totalPriceCents: 150,
				}),
			]),
			receipt(
				"Lidl",
				[
					line({
						rawName: "Tomate",
						productType: "Tomato",
						unit: "kg",
						quantity: null,
						totalPriceCents: 160,
					}),
				],
				160,
				"2026-08-21",
			),
		);
		const [tomate] = await db
			.select()
			.from(schema.products)
			.where(eq(schema.products.rawName, "Tomate"));

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toEqual([]);
		expect(omittedForNoPrintedAmount.get(tomate.id)).toBe(2);
	});

	it("keeps a kg line whose weight was printed, dividing by it", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Tomate",
					unit: "kg",
					quantity: 0.5,
					totalPriceCents: 150,
				}),
			]),
		);

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toMatchObject([{ unit: "kg", quantity: 0.5 }]);
	});

	it("carries the printed price per kg, but not a discounted line's net one", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Pimento",
					unit: "kg",
					quantity: 0.328,
					unitPriceCents: 299,
					grossPriceCents: 98,
					totalPriceCents: 98,
				}),
				line({
					rawName: "Tomate",
					unit: "kg",
					quantity: 0.5,
					unitPriceCents: 300,
					grossPriceCents: 150,
					discountCents: 30,
					totalPriceCents: 120,
				}),
			]),
		);

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(
			Object.fromEntries(
				purchases.map((p) => [p.productName, p.printedUnitPriceCents]),
			),
		).toEqual({ Pimento: 299, Tomate: null });
	});

	it("says what each purchase is, and which receipt it was on", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Coxas de frango",
					productType: "Chicken Thighs",
					category: "MEAT_SEAFOOD",
					subcategory: "Fresh Poultry",
				}),
				line({ rawName: "Leite" }),
			]),
		);
		const [saved] = await db.select().from(schema.receipts);

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toHaveLength(2);
		expect(purchases.map((p) => p.receiptId)).toEqual([saved.id, saved.id]);
		expect(
			purchases.find((p) => p.productName === "Coxas de frango"),
		).toMatchObject({
			productTypeName: "Chicken Thighs",
			subcategoryId: "MEAT_SEAFOOD:fresh-poultry",
		});
	});

	it("keeps two pack sizes of the same product type as distinct products", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Cafe 250G",
					productType: "Coffee",
					unit: "pieces",
					totalPriceCents: 250,
				}),
				line({
					rawName: "Cafe 1KG",
					productType: "Coffee",
					unit: "pieces",
					totalPriceCents: 900,
				}),
			]),
		);

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		const ids = new Set(purchases.map((p) => p.productId));
		expect(ids.size).toBe(2);
		expect(purchases.map((p) => p.productName).sort()).toEqual([
			"Cafe 1KG",
			"Cafe 250G",
		]);
	});

	it("excludes a line saved before the breakdown columns existed", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		await db
			.update(schema.receiptItems)
			.set({ grossPriceCents: null, unit: null, quantityPrinted: null });

		const { purchases, omittedForNoPrintedAmount } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toEqual([]);
		expect(omittedForNoPrintedAmount.size).toBe(0);
	});

	it("is scoped to the requesting user", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser("someone-else");
		expect(purchases).toEqual([]);
	});
});

describe("getFirstReceiptDateForUser", () => {
	it("returns the earliest transaction date on record", async () => {
		await confirm(
			{
				store: { name: "Continente", address: null },
				receipt: {
					transactionDate: "2026-08-20",
					totalPaidCents: 150,
					currency: "EUR",
					items: [line({ rawName: "Banana", totalPriceCents: 150 })],
				},
			},
			{
				store: { name: "Lidl", address: null },
				receipt: {
					transactionDate: "2026-03-01",
					totalPaidCents: 200,
					currency: "EUR",
					items: [line({ rawName: "Apple", totalPriceCents: 200 })],
				},
			},
		);

		await expect(
			receiptsServer.getFirstReceiptDateForUser(USER_ID),
		).resolves.toEqual(new Date("2026-03-01"));
	});

	it("returns null when the user has no receipts", async () => {
		await expect(
			receiptsServer.getFirstReceiptDateForUser(USER_ID),
		).resolves.toBeNull();
	});
});

describe("storeIdsForUser", () => {
	it("scopes the candidate stores to the requesting user", async () => {
		await confirm(receipt("Continente", [line({ rawName: "Milk" })]));

		await expect(
			receiptsServer.storeIdsForUser("someone-else", () => true),
		).resolves.toEqual([]);
	});

	it("lets the predicate fold a chain across its branch names, via chainOf", async () => {
		await confirm(
			receipt("Continente Bom Dia Benfica", [line({ rawName: "Milk" })]),
			receipt("MODELO Continente Amadora", [line({ rawName: "Bread" })]),
			receipt("Lidl", [line({ rawName: "Eggs" })]),
		);

		const ids = await receiptsServer.storeIdsForUser(
			USER_ID,
			(store) => chainOf(store.name, store.address) === "CONTINENTE",
		);

		const page = await receiptsServer.listReceiptsForUser(USER_ID, {
			storeIds: ids,
		});
		expect(page.rows.map((r) => r.storeName).sort()).toEqual([
			"CONTINENTE BOM DIA BENFICA",
			"MODELO CONTINENTE AMADORA",
		]);
	});

	it("lets the predicate read the address, for a branch named only by its place", async () => {
		const at = (name: string, address: string) => {
			const base = receipt(name, [line({ rawName: "Milk" })]);
			return { ...base, store: { name, address } };
		};
		await confirm(
			at("BOAVISTA", "R Actor António Silva,N7,1649-033 Lisboa"),
			at("BOAVISTA", "Rua das Flores 12, 4000-001 Porto"),
		);

		const ids = await receiptsServer.storeIdsForUser(
			USER_ID,
			(store) => chainOf(store.name, store.address) === "PINGO DOCE",
		);
		const page = await receiptsServer.listReceiptsForUser(USER_ID, {
			storeIds: ids,
		});
		expect(page.rows.map((r) => r.storeName)).toEqual(["BOAVISTA"]);
	});
});

describe("listReceiptsForUser", () => {
	it("scopes to the requesting user", async () => {
		await confirm(
			receipt("Continente", [line({ rawName: "Milk", totalPriceCents: 500 })]),
		);

		await expect(
			receiptsServer.listReceiptsForUser("someone-else"),
		).resolves.toEqual({ rows: [], hasMore: false });
	});

	it("orders newest first and reports the item count and thumbnail fields", async () => {
		await confirm(
			receipt(
				"Continente",
				[
					line({ rawName: "Banana", totalPriceCents: 150 }),
					line({ rawName: "Apple", totalPriceCents: 200 }),
				],
				undefined,
				"2026-08-10",
			),
			receipt(
				"Lidl",
				[line({ rawName: "Milk", totalPriceCents: 300 })],
				undefined,
				"2026-08-20",
			),
		);

		const page = await receiptsServer.listReceiptsForUser(USER_ID);
		expect(page.hasMore).toBe(false);
		expect(page.rows.map((r) => r.storeName)).toEqual(["LIDL", "CONTINENTE"]);
		expect(page.rows[1].itemCount).toBe(2);
		expect(page.rows[0]).toMatchObject({
			sourcePublicId: source.publicId,
			sourceContentType: source.contentType,
		});
	});

	it("returns the first N pages whole, in a stable same-day order", async () => {
		await confirm(
			receipt("A", [line({ rawName: "Item 1" })], undefined, "2026-08-01"),
			receipt("B", [line({ rawName: "Item 2" })], undefined, "2026-08-02"),
			receipt("C", [line({ rawName: "Item 3" })], undefined, "2026-08-02"),
			receipt("D", [line({ rawName: "Item 4" })], undefined, "2026-08-03"),
		);

		const one = await receiptsServer.listReceiptsForUser(USER_ID, {
			pageSize: 2,
		});
		expect(one.rows).toHaveLength(2);
		expect(one.hasMore).toBe(true);

		const two = await receiptsServer.listReceiptsForUser(USER_ID, {
			pageSize: 2,
			pages: 2,
		});
		expect(two.rows).toHaveLength(4);
		expect(two.hasMore).toBe(false);
		// Page one is a prefix of pages one-and-two — "Load more" only appends.
		expect(two.rows.slice(0, 2).map((r) => r.id)).toEqual(
			one.rows.map((r) => r.id),
		);
		expect(two.rows[0].storeName).toBe("D");
		expect(two.rows[3].storeName).toBe("A");
	});

	it("filters to a set of resolved storeIds, and an empty set matches nothing", async () => {
		await confirm(
			receipt("Continente", [line({ rawName: "Milk" })]),
			receipt("Lidl", [line({ rawName: "Bread" })]),
		);
		const [continente] = await db
			.select()
			.from(schema.stores)
			.where(eq(schema.stores.name, "CONTINENTE"));

		const page = await receiptsServer.listReceiptsForUser(USER_ID, {
			storeIds: [continente.id],
		});
		expect(page.rows.map((r) => r.storeName)).toEqual(["CONTINENTE"]);

		await expect(
			receiptsServer.listReceiptsForUser(USER_ID, { storeIds: [] }),
		).resolves.toEqual({ rows: [], hasMore: false });
	});

	it("filters to a set of receiptIds, still only this user's", async () => {
		await confirm(
			receipt("Continente", [line({ rawName: "Milk" })]),
			receipt("Lidl", [line({ rawName: "Bread" })]),
		);
		await confirmAs(
			OTHER_USER_ID,
			receipt("Aldi", [line({ rawName: "Eggs" })]),
		);
		const all = await db.select().from(schema.receipts);
		const lidl = (
			await receiptsServer.listReceiptsForUser(USER_ID)
		).rows.filter((row) => row.storeName === "LIDL");

		await expect(
			receiptsServer.listReceiptsForUser(USER_ID, {
				receiptIds: lidl.map((row) => row.id),
			}),
		).resolves.toMatchObject({ rows: [{ storeName: "LIDL" }] });
		const everyId = await receiptsServer.listReceiptsForUser(USER_ID, {
			receiptIds: all.map((row) => row.id),
		});
		expect(everyId.rows.map((row) => row.storeName).sort()).toEqual([
			"CONTINENTE",
			"LIDL",
		]);
		await expect(
			receiptsServer.listReceiptsForUser(USER_ID, { receiptIds: [] }),
		).resolves.toEqual({ rows: [], hasMore: false });
	});
});

describe("getSearchRowsForUser", () => {
	it("reads every item with its names, newest receipt first and then as printed", async () => {
		await confirm(
			receipt(
				"Continente",
				[
					line({ rawName: "LEITE MG UHT 1L", productType: "Whole Milk" }),
					line({ rawName: "Pao", productType: "Bread" }),
				],
				undefined,
				"2026-08-01",
			),
			receipt(
				"Lidl",
				[
					line({
						rawName: "Ovos",
						productType: "Eggs",
						category: "DAIRY",
						subcategory: "Eggs",
						totalPriceCents: 230,
					}),
				],
				undefined,
				"2026-08-02",
			),
		);

		const rows = await receiptsServer.getSearchRowsForUser(USER_ID);
		expect(rows.map((row) => row.rawName)).toEqual([
			"Ovos",
			"LEITE MG UHT 1L",
			"Pao",
		]);
		expect(rows[0]).toMatchObject({
			storeName: "LIDL",
			productTypeName: "Eggs",
			subcategoryId: "DAIRY:eggs",
			categoryId: "DAIRY",
			totalPriceCents: 230,
			totalPaidCents: 230,
			transactionDate: new Date("2026-08-02"),
		});
		// The same order as the list, which pages through the receipts found.
		const list = await receiptsServer.listReceiptsForUser(USER_ID);
		expect([...new Set(rows.map((row) => row.receiptId))]).toEqual(
			list.rows.map((row) => row.id),
		);
	});

	it("covers only the period asked for, and the requesting user", async () => {
		await confirm(
			receipt("Lidl", [line({ rawName: "Old" })], undefined, "2026-01-10"),
			receipt("Lidl", [line({ rawName: "New" })], undefined, "2026-08-10"),
		);
		const rows = await receiptsServer.getSearchRowsForUser(USER_ID, {
			from: new Date("2026-08-01"),
		});
		expect(rows.map((row) => row.rawName)).toEqual(["New"]);
		await expect(
			receiptsServer.getSearchRowsForUser(OTHER_USER_ID),
		).resolves.toEqual([]);
	});
});

describe("getItemsForUser", () => {
	it("reads items as the receipt page does, and no one else's", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		await confirmAs(
			OTHER_USER_ID,
			receipt("Lidl", [line({ rawName: "Ovos" })]),
		);
		const ids = (await db.select().from(schema.receiptItems)).map(
			(item) => item.id,
		);
		expect(ids).toHaveLength(2);

		const [saved] = (await receiptsServer.listReceiptsForUser(USER_ID)).rows;
		const page = await receiptsServer.getReceiptForUser(USER_ID, saved.id);
		await expect(receiptsServer.getItemsForUser(USER_ID, ids)).resolves.toEqual(
			page?.items,
		);
		await expect(receiptsServer.getItemsForUser(USER_ID, [])).resolves.toEqual(
			[],
		);
	});
});

describe("getProductTypeName", () => {
	it("returns the stored display name", async () => {
		await confirm(
			receipt("Continente", [
				line({ rawName: "Leite", productType: "Whole Milk" }),
			]),
		);
		const [milk] = await db
			.select()
			.from(schema.productTypes)
			.where(eq(schema.productTypes.name, "Whole Milk"));

		await expect(receiptsServer.getProductTypeName(milk.id)).resolves.toBe(
			"Whole Milk",
		);
	});

	it("returns null for an id that doesn't exist", async () => {
		await expect(
			receiptsServer.getProductTypeName("no-such-id"),
		).resolves.toBeNull();
	});
});

describe("getReceiptMonthSubtotalsForUser", () => {
	it("buckets receipts by calendar month, newest month first", async () => {
		// With a time, as a scan reads it. A bare date is midnight UTC, which west
		// of UTC falls in the month before.
		await confirm(
			receipt(
				"Continente",
				[line({ rawName: "Milk", totalPriceCents: 500 })],
				undefined,
				"2026-07-15T12:00:00",
			),
			receipt(
				"Lidl",
				[line({ rawName: "Bread", totalPriceCents: 300 })],
				undefined,
				"2026-08-01T12:00:00",
			),
			receipt(
				"Lidl",
				[line({ rawName: "Eggs", totalPriceCents: 400 })],
				undefined,
				"2026-08-20T12:00:00",
			),
		);

		await expect(
			receiptsServer.getReceiptMonthSubtotalsForUser(USER_ID),
		).resolves.toEqual([
			{ monthKey: "2026-08", totalCents: 700, receiptCount: 2 },
			{ monthKey: "2026-07", totalCents: 500, receiptCount: 1 },
		]);
	});

	it("respects the same store filter the list uses", async () => {
		await confirm(
			receipt("Continente", [line({ rawName: "Milk", totalPriceCents: 500 })]),
			receipt("Lidl", [line({ rawName: "Bread", totalPriceCents: 300 })]),
		);
		const [lidl] = await db
			.select()
			.from(schema.stores)
			.where(eq(schema.stores.name, "LIDL"));

		await expect(
			receiptsServer.getReceiptMonthSubtotalsForUser(USER_ID, {
				storeIds: [lidl.id],
			}),
		).resolves.toEqual([
			{ monthKey: "2026-08", totalCents: 300, receiptCount: 1 },
		]);
	});
});

describe("getReceiptForUser", () => {
	it("returns the receipt with its store name and lines", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Leite",
					category: "DAIRY",
					subcategory: "Milk & Cream",
					totalPriceCents: 178,
				}),
				line({
					rawName: "Pão",
					category: "BAKERY",
					subcategory: "Bread & Rolls",
					totalPriceCents: 149,
				}),
			]),
		);
		const [row] = await db.select().from(schema.receipts);

		const found = await receiptsServer.getReceiptForUser(USER_ID, row.id);
		expect(found).toMatchObject({
			id: row.id,
			storeName: "LIDL",
			totalPaidCents: 327,
		});
		expect(found?.items.map((i) => i.rawName).sort()).toEqual(["Leite", "Pão"]);
		expect(
			found?.items.find((i) => i.rawName === "Leite")?.subcategoryName,
		).toBe("Milk & Cream");
	});

	it("keeps the printed price breakdown, net total untouched", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Leite",
					unitPriceCents: 99,
					grossPriceCents: 198,
					discountCents: 20,
					totalPriceCents: 178,
					taxClass: "A",
					taxRatePercent: 6,
					discountPercent: 10,
					quantity: 2,
					unit: "pieces",
				}),
			]),
		);
		const [row] = await db.select().from(schema.receipts);

		const found = await receiptsServer.getReceiptForUser(USER_ID, row.id);
		expect(found?.items[0]).toMatchObject({
			totalPriceCents: 178,
			grossPriceCents: 198,
			discountCents: 20,
			taxClass: "A",
			taxRatePercent: 6,
			discountPercent: 10,
			originalUnitPriceCents: null,
			loyaltyDiscountCents: null,
			unit: "pieces",
			quantityPrinted: 2,
		});
	});

	it("is undefined for another user's receipt", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const [row] = await db.select().from(schema.receipts);

		await expect(
			receiptsServer.getReceiptForUser("someone-else", row.id),
		).resolves.toBeUndefined();
	});

	it("is undefined for an id that does not exist", async () => {
		await expect(
			receiptsServer.getReceiptForUser(USER_ID, "no-such-id"),
		).resolves.toBeUndefined();
	});
});

describe("the extraction record", () => {
	const record: ExtractionRecord = {
		extractionModel: "extraction-model-2026-01-01",
		extractionReasoningEffort: "medium",
		extractionPromptHash: "c94cac838173",
		classificationModel: "classification-model-2026-01-01",
		classificationPromptHash: "0123456789ab",
		extractionOutput: { store: { name: "LIDL" }, items: [{ name: "LEITE" }] },
		classificationOutput: {
			isPurchase: true,
			items: [{ category: "DAIRY", subcategory: "Milk & Cream" }],
		},
	};

	it("is saved with the receipt, the models' answers as they came", async () => {
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: receipt("Lidl", [line({ rawName: "Leite" })]),
					source,
					extraction: { record, source: "email" },
				},
			],
			USER_ID,
		);

		const [saved] = await db.select().from(schema.receipts);
		const rows = await db.select().from(schema.receiptExtractions);
		expect(rows).toEqual([
			{
				...record,
				id: expect.any(String),
				receiptId: saved.id,
				userId: USER_ID,
				createdAt: expect.any(Date),
				source: "email",
			},
		]);
	});

	it("is left out for a review that has none, and the receipt still saves", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));

		expect(await db.select().from(schema.receipts)).toHaveLength(1);
		expect(await db.select().from(schema.receiptExtractions)).toEqual([]);
	});

	it("is not written when the save is refused", async () => {
		await expect(
			receiptsServer.persistExtractedReceipts(
				[
					{
						data: receipt("Lidl", [
							line({ rawName: "Leite", subcategory: "Not a name" }),
						]),
						source,
						extraction: { record, source: "upload" },
					},
				],
				USER_ID,
			),
		).rejects.toThrow();

		expect(await db.select().from(schema.receipts)).toEqual([]);
		expect(await db.select().from(schema.receiptExtractions)).toEqual([]);
	});

	it("goes when its receipt is deleted, and only then", async () => {
		await receiptsServer.persistExtractedReceipts(
			[
				{
					data: receipt("Lidl", [line({ rawName: "Leite" })]),
					source,
					extraction: { record, source: "upload" },
				},
			],
			USER_ID,
		);
		const [row] = await db.select().from(schema.receipts);

		await receiptsServer.deleteReceiptForUser(OTHER_USER_ID, row.id);
		expect(await db.select().from(schema.receiptExtractions)).toHaveLength(1);

		await receiptsServer.deleteReceiptForUser(USER_ID, row.id);
		expect(await db.select().from(schema.receiptExtractions)).toEqual([]);
	});
});

describe("deleteReceiptForUser", () => {
	it("deletes the receipt, its items and its source file", async () => {
		await confirm(
			receipt("Lidl", [line({ rawName: "Leite" }), line({ rawName: "Pão" })]),
		);
		const [row] = await db.select().from(schema.receipts);

		await expect(
			receiptsServer.deleteReceiptForUser(USER_ID, row.id),
		).resolves.toBe(true);

		expect(await db.select().from(schema.receipts)).toHaveLength(0);
		expect(
			await db
				.select()
				.from(schema.receiptItems)
				.where(eq(schema.receiptItems.receiptId, row.id)),
		).toHaveLength(0);
		expect(deleteReceiptFile).toHaveBeenCalledWith(source.publicId);
	});

	it("returns false and deletes nothing for another user's receipt", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const [row] = await db.select().from(schema.receipts);

		await expect(
			receiptsServer.deleteReceiptForUser("someone-else", row.id),
		).resolves.toBe(false);

		expect(await db.select().from(schema.receipts)).toHaveLength(1);
		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});

	it("returns false for an id that does not exist", async () => {
		await expect(
			receiptsServer.deleteReceiptForUser(USER_ID, "no-such-id"),
		).resolves.toBe(false);
		expect(deleteReceiptFile).not.toHaveBeenCalled();
	});
});

describe("updateReceiptForUser", () => {
	async function saved() {
		const [row] = await db.select().from(schema.receipts);
		const detail = await receiptsServer.getReceiptForUser(USER_ID, row.id);
		if (!detail) throw new Error("expected the saved receipt");
		return detail;
	}

	it("rewrites the store, date, total and lines, leaving no orphaned items", async () => {
		await confirm(
			receipt("Lidl", [
				line({ rawName: "Leite", totalPriceCents: 178 }),
				line({ rawName: "Pão", totalPriceCents: 149 }),
			]),
		);
		const before = await saved();

		const edited = receipt(
			"Aldi",
			[line({ rawName: "Leite", totalPriceCents: 199 })],
			199,
			"2026-08-21T12:00:00.000Z",
		);
		await expect(
			receiptsServer.updateReceiptForUser(USER_ID, before.id, edited),
		).resolves.toEqual({ otherReceipts: 0 });

		const after = await saved();
		expect(after).toMatchObject({
			id: before.id,
			storeName: "ALDI",
			totalPaidCents: 199,
			sourcePublicId: source.publicId,
		});
		expect(after.transactionDate.toISOString()).toBe(
			"2026-08-21T12:00:00.000Z",
		);
		expect(after.items.map((i) => [i.rawName, i.totalPriceCents])).toEqual([
			["Leite", 199],
		]);
		expect(await db.select().from(schema.receiptItems)).toHaveLength(1);
	});

	it("writes the deposits, and reads them back", async () => {
		const withDeposit = receipt(
			"Lidl",
			[line({ rawName: "Leite", totalPriceCents: 178 })],
			198,
		);
		withDeposit.receipt.depositCents = 20;
		await confirm(withDeposit);
		const before = await saved();
		expect(before.depositCents).toBe(20);
		expect(before.items).toHaveLength(1);

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		const edited = savedReceiptToExtraction(before);
		edited.receipt.depositCents = -10;
		await receiptsServer.updateReceiptForUser(USER_ID, before.id, edited);
		expect((await saved()).depositCents).toBe(-10);

		delete edited.receipt.depositCents;
		await receiptsServer.updateReceiptForUser(USER_ID, before.id, edited);
		expect((await saved()).depositCents).toBe(0);
	});

	it("re-points an untouched line at the product it already had", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const [itemBefore] = await db.select().from(schema.receiptItems);
		const before = await saved();

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		await receiptsServer.updateReceiptForUser(
			USER_ID,
			before.id,
			savedReceiptToExtraction(before),
		);

		const [itemAfter] = await db.select().from(schema.receiptItems);
		expect(itemAfter.productId).toBe(itemBefore.productId);
		expect(await db.select().from(schema.products)).toHaveLength(1);
	});

	it("names a line saved with a blank product type on resave, without writing an alias fix", async () => {
		// Saves no longer write a blank type, so the old shape is seeded: the
		// line's product moved onto the unnamed `${subcategoryId}:` type.
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		await db.insert(schema.productTypes).values({
			id: "PRODUCE:fresh-fruit:",
			name: "",
			subcategoryId: "PRODUCE:fresh-fruit",
		});
		await db
			.update(schema.products)
			.set({ productTypeId: "PRODUCE:fresh-fruit:" });
		const before = await saved();
		expect(before.items[0].productTypeName).toBe("");

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		await receiptsServer.updateReceiptForUser(
			USER_ID,
			before.id,
			savedReceiptToExtraction(before),
		);

		expect((await saved()).items[0].productTypeName).toBe("Leite");
		expect(
			await db
				.select()
				.from(schema.productAliases)
				.where(eq(schema.productAliases.userId, USER_ID)),
		).toEqual([]);
	});

	it("keeps a kg line's unprinted weight null through a resave, rather than fabricating one from the net quantity", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Tomate",
					unit: "kg",
					quantity: null,
					totalPriceCents: 150,
				}),
			]),
		);
		const before = await saved();
		expect(before.items[0]).toMatchObject({
			unit: "kg",
			quantityPrinted: null,
		});

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		await receiptsServer.updateReceiptForUser(
			USER_ID,
			before.id,
			savedReceiptToExtraction(before),
		);

		const after = await saved();
		expect(after.items[0]).toMatchObject({ unit: "kg", quantityPrinted: null });
	});

	it("stores only a size a person typed or cleared, and keeps it through edits", async () => {
		await confirm(
			receipt("Lidl", [
				line({ rawName: "CENOURA EMB. 500 G" }),
				line({ rawName: "QUEIJO COTTAGE", packSize: "180g" }),
				line({ rawName: "CLARA LIQUIDA 300 ML", packSize: "" }),
				line({ rawName: "TOMATE 1KG", packSize: "2 kg", unit: "kg" }),
			]),
		);
		const sizes = async () => (await saved()).items.map((i) => i.packSize);
		expect(await sizes()).toEqual([null, "180 g", "", null]);

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		const before = await saved();
		const edited = savedReceiptToExtraction(before);
		await receiptsServer.updateReceiptForUser(USER_ID, before.id, edited);
		expect(await sizes()).toEqual([null, "180 g", "", null]);

		// Typing what the name says is not a size of its own, unless it replaces
		// one on record: that answer is the one to remember next time.
		edited.receipt.items[0].packSize = "500 g";
		edited.receipt.items[2].packSize = "300 ml";
		await receiptsServer.updateReceiptForUser(USER_ID, before.id, edited);
		expect(await sizes()).toEqual([null, "180 g", "300 ml", null]);

		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases.map((p) => p.packSize)).toEqual([
			null,
			"180 g",
			"300 ml",
			null,
		]);
	});

	it("shows a pack saved as a weight as the pack it was", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "FILETES PEIXE 400G",
					unit: "kg",
					quantity: 0.4,
					unitPriceCents: 998,
					totalPriceCents: 399,
				}),
			]),
		);
		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		expect(
			savedReceiptToExtraction(await saved()).receipt.items[0],
		).toMatchObject({ unit: "pieces", quantity: 1, totalPriceCents: 399 });
		const { purchases } =
			await receiptsServer.getPriceHistoryPurchasesForUser(USER_ID);
		expect(purchases).toMatchObject([
			{ unit: "pieces", quantity: 1, printedUnitPriceCents: null },
		]);
	});

	it("honours a category fix even when an alias names the old product, and writes your own alias for it", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Frango",
					category: "PRODUCE",
					subcategory: "Fresh Fruit",
					productType: "Chicken",
				}),
			]),
		);
		const before = await saved();
		const [productBefore] = await db.select().from(schema.products);
		const [globalBefore] = await db.select().from(schema.productAliases);

		const extraction = receipt("Lidl", [
			line({
				rawName: "Frango",
				category: "MEAT_SEAFOOD",
				subcategory: "Fresh Poultry",
				productType: "Chicken",
			}),
		]);
		await receiptsServer.updateReceiptForUser(USER_ID, before.id, extraction);

		const after = await saved();
		expect(after.items[0]).toMatchObject({
			categoryId: "MEAT_SEAFOOD",
			subcategoryName: "Fresh Poultry",
		});
		const [stillThere] = await db
			.select()
			.from(schema.products)
			.where(eq(schema.products.id, productBefore.id));
		expect(stillThere).toEqual(productBefore);

		const aliases = await db.select().from(schema.productAliases);
		expect(aliases).toHaveLength(2);
		expect(aliases).toContainEqual(globalBefore);
		const [item] = await db.select().from(schema.receiptItems);
		expect(aliases).toContainEqual(
			expect.objectContaining({ userId: USER_ID, productId: item.productId }),
		);
	});

	it("does not replay an untouched line as a fix over a newer one", async () => {
		// Receipt 1 saves Frango as fruit; a later receipt fixes it to poultry.
		// Re-saving receipt 1 with only its date changed must not point your
		// alias back at fruit.
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Frango",
					category: "PRODUCE",
					subcategory: "Fresh Fruit",
					productType: "Chicken",
				}),
			]),
		);
		const first = await saved();
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Frango",
					category: "MEAT_SEAFOOD",
					subcategory: "Fresh Poultry",
					productType: "Chicken",
				}),
			]),
		);
		const ownBefore = await db
			.select()
			.from(schema.productAliases)
			.where(eq(schema.productAliases.userId, USER_ID));
		expect(ownBefore).toHaveLength(1);

		const { savedReceiptToExtraction } = await import(
			"~/lib/saved-receipt-draft"
		);
		const resave = savedReceiptToExtraction(first);
		resave.receipt.transactionDate = "2026-08-19T12:00:00.000Z";
		await receiptsServer.updateReceiptForUser(USER_ID, first.id, resave);

		expect(
			await db
				.select()
				.from(schema.productAliases)
				.where(eq(schema.productAliases.userId, USER_ID)),
		).toEqual(ownBefore);
	});

	it("returns null and changes nothing for another user's receipt", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const before = await saved();

		await expect(
			receiptsServer.updateReceiptForUser(
				"someone-else",
				before.id,
				receipt("Aldi", [line({ rawName: "Hacked" })]),
			),
		).resolves.toBeNull();

		expect(await saved()).toEqual(before);
	});

	it("writes nothing when the receipt is deleted between the ownership check and the write", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const before = await saved();

		const batch = db.batch.bind(db);
		const spy = vi
			.spyOn(db, "batch")
			.mockImplementationOnce(async (queries) => {
				await receiptsServer.deleteReceiptForUser(USER_ID, before.id);
				return batch(queries);
			});
		try {
			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					before.id,
					receipt("Aldi", [line({ rawName: "Pão" })]),
				),
			).rejects.toThrow();
		} finally {
			spy.mockRestore();
		}

		expect(await db.select().from(schema.receipts)).toHaveLength(0);
		expect(await db.select().from(schema.receiptItems)).toHaveLength(0);
		// The batch rolled back whole, the new store with it.
		expect(
			(await db.select().from(schema.stores)).map((store) => store.name),
		).toEqual(["LIDL"]);
	});

	it("refuses an out-of-range year before writing anything", async () => {
		await confirm(receipt("Lidl", [line({ rawName: "Leite" })]));
		const before = await saved();

		await expect(
			receiptsServer.updateReceiptForUser(
				USER_ID,
				before.id,
				receipt("Aldi", [line({ rawName: "Leite" })], 100, "0309-08-20"),
			),
		).rejects.toThrow(/outside/);

		expect(await saved()).toEqual(before);
	});

	describe("with the same item on other receipts", () => {
		const eggWhites = (overrides: Partial<Line> = {}) =>
			line({
				rawName: "Clara de ovo 320 ml",
				category: "DAIRY",
				subcategory: "Eggs",
				productType: "Pasteurized Egg Whites",
				...overrides,
			});
		const fixed = (overrides: Partial<Line> = {}) =>
			eggWhites({ productType: "Liquid Egg Whites", ...overrides });

		/** Every saved item: whose, on which day's receipt, and what it is filed as. */
		async function filed() {
			return db
				.select({
					day: sql<string>`date(${schema.receipts.transactionDate}, 'unixepoch')`,
					userId: schema.receipts.userId,
					rawName: schema.products.rawName,
					productId: schema.receiptItems.productId,
					productTypeId: schema.products.productTypeId,
					totalPriceCents: schema.receiptItems.totalPriceCents,
					pantryRelevant: schema.receiptItems.pantryRelevant,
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
				.orderBy(schema.receipts.transactionDate, schema.products.rawName);
		}

		async function receiptOn(day: string, userId = USER_ID): Promise<string> {
			const rows = await db.select().from(schema.receipts);
			const row = rows.find(
				(each) =>
					each.userId === userId &&
					each.transactionDate.toISOString().startsWith(day),
			);
			if (!row) throw new Error(`no receipt on ${day}`);
			return row.id;
		}

		const on = (day: string, ...items: Line[]) =>
			receipt("Froiz", items, undefined, day);

		it("changes them too when asked, and leaves what was paid alone", async () => {
			await confirm(
				on("2026-08-01", eggWhites({ totalPriceCents: 210 })),
				on(
					"2026-08-02",
					// Another spelling of the name and size, and another size.
					eggWhites({ rawName: "CLARA DE OVO 320ML", totalPriceCents: 220 }),
					eggWhites({ rawName: "Clara de ovo 500 ml" }),
				),
				on("2026-08-03", eggWhites()),
			);

			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					await receiptOn("2026-08-03"),
					on("2026-08-03", fixed()),
					[0],
				),
			).resolves.toEqual({ otherReceipts: 2 });

			const rows = await filed();
			const small = rows.filter((row) => !row.rawName.includes("500"));
			expect(small.map((row) => row.totalPriceCents)).toEqual([210, 220, 100]);
			expect(new Set(small.map((row) => row.productTypeId))).toEqual(
				new Set(["DAIRY:eggs:liquid-egg-whites"]),
			);
			// One product, so one price history.
			expect(new Set(small.map((row) => row.productId)).size).toBe(1);
			const large = rows.filter((row) => row.rawName.includes("500"));
			expect(large.map((row) => row.productTypeId)).toEqual([
				"DAIRY:eggs:pasteurized-egg-whites",
			]);
		});

		it("leaves them alone when not asked", async () => {
			await confirm(
				on("2026-08-01", eggWhites()),
				on("2026-08-02", eggWhites()),
			);
			const [other] = await filed();

			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					await receiptOn("2026-08-02"),
					on("2026-08-02", fixed()),
				),
			).resolves.toEqual({ otherReceipts: 0 });

			const [after, edited] = await filed();
			expect(after).toEqual(other);
			expect(edited.productTypeId).toBe("DAIRY:eggs:liquid-egg-whites");
		});

		it("never touches another account's receipts", async () => {
			await confirmAs(OTHER_USER_ID, on("2026-08-01", eggWhites()));
			await confirm(
				on("2026-08-02", eggWhites()),
				on("2026-08-03", eggWhites()),
			);
			const [theirs] = await filed();

			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					await receiptOn("2026-08-03"),
					on("2026-08-03", fixed()),
					[0],
				),
			).resolves.toEqual({ otherReceipts: 1 });

			const rows = await filed();
			expect(rows.filter((row) => row.userId === OTHER_USER_ID)).toEqual([
				theirs,
			]);
		});

		it("changes nothing anywhere for someone else's receipt", async () => {
			await confirmAs(OTHER_USER_ID, on("2026-08-01", eggWhites()));
			await confirm(on("2026-08-02", eggWhites()));
			const before = await filed();

			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					await receiptOn("2026-08-01", OTHER_USER_ID),
					on("2026-08-01", fixed()),
					[0],
				),
			).resolves.toBeNull();
			expect(await filed()).toEqual(before);
		});

		it("carries the food flag along, both ways", async () => {
			await confirm(
				on("2026-08-01", eggWhites()),
				on("2026-08-02", eggWhites()),
			);
			const id = await receiptOn("2026-08-02");
			const save = (item: Line) =>
				receiptsServer.updateReceiptForUser(
					USER_ID,
					id,
					on("2026-08-02", item),
					[0],
				);

			await save(
				eggWhites({
					category: "OTHER",
					subcategory: "Not Food",
					pantryRelevant: false,
				}),
			);
			expect((await filed()).map((row) => row.pantryRelevant)).toEqual([
				false,
				false,
			]);

			await save(eggWhites());
			expect((await filed()).map((row) => row.pantryRelevant)).toEqual([
				true,
				true,
			]);
		});

		it("changes them when a second copy on this receipt already had the fix", async () => {
			await confirm(
				on("2026-08-01", eggWhites()),
				on("2026-08-02", eggWhites(), fixed()),
			);

			await expect(
				receiptsServer.updateReceiptForUser(
					USER_ID,
					await receiptOn("2026-08-02"),
					on("2026-08-02", fixed(), fixed()),
					[0],
				),
			).resolves.toEqual({ otherReceipts: 1 });
			expect(new Set((await filed()).map((row) => row.productTypeId))).toEqual(
				new Set(["DAIRY:eggs:liquid-egg-whites"]),
			);
		});
	});
});
