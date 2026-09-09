import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExtractedReceipt } from "~/lib/openai.server";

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

const source = {
	publicId: "receipts/user-1/abc.pdf",
	filename: "receipt.pdf",
	contentType: "application/pdf",
};

type Line = ExtractedReceipt["receipt"]["items"][number];

function line(overrides: Partial<Line> & Pick<Line, "rawName">): Line {
	return {
		category: "PROD",
		subcategory: "Fruits",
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
 * A confirm payload as a tab opened before relevance shipped would send it:
 * no `receiptKind`, no `pantryRelevant`, at either level. The review payload
 * is client JSON, so this shape can genuinely still arrive, and the fields it
 * omits are named here rather than cast away.
 */
type LegacyExtracted = {
	store: ExtractedReceipt["store"];
	receipt: Omit<
		ExtractedReceipt["receipt"],
		"receiptKind" | "pantryRelevant" | "items"
	> & { items: Omit<Line, "pantryRelevant">[] };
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
			receiptKind: "grocery",
			pantryRelevant: true,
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

beforeAll(async () => {
	const client = createClient({ url: databaseUrl });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();

	receiptsServer = await import("~/lib/receipts.server");
	({ db, schema } = await import("../../db"));

	await db
		.insert(schema.user)
		.values({ id: USER_ID, email: "one@example.com" });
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

describe("subcategory canonicalisation", () => {
	it("files two spellings of one subcategory under one row", async () => {
		// Before this was fixed, the second confirm was a 500: the lookup
		// compared display names and missed, then tried to insert the id the
		// first row already held.
		await confirm(
			receipt("Loja A", [
				line({ rawName: "Alface", subcategory: "Vegetables" }),
			]),
			receipt("Loja B", [
				line({ rawName: "Cenoura", subcategory: "vegetables" }),
			]),
		);

		const rows = await db.select().from(schema.subcategories);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: "PROD:vegetables",
			name: "Vegetables",
		});
	});

	it("stores the canonical spelling even when no spelling of it matched", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Gelado",
					category: "FROZEN",
					subcategory: "ice cream",
				}),
			]),
		);

		const [row] = await db.select().from(schema.subcategories);
		expect(row.name).toBe("Ice Cream");
	});

	it("keeps an off-vocabulary subcategory as the proposal it is", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Rebucados",
					category: "PANTRY",
					subcategory: "Sweets",
				}),
			]),
		);

		const [row] = await db.select().from(schema.subcategories);
		expect(row).toMatchObject({ id: "PANTRY:sweets", name: "Sweets" });
	});

	it("collapses two spellings of one proposal too", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "Rebucados",
					category: "PANTRY",
					subcategory: "Sweets",
				}),
			]),
			receipt("Loja B", [
				line({ rawName: "Gomas", category: "PANTRY", subcategory: "SWEETS" }),
			]),
		);

		const rows = await db.select().from(schema.subcategories);
		expect(rows).toHaveLength(1);
		// First spelling in wins the display name; later ones resolve onto it.
		expect(rows[0].name).toBe("Sweets");
	});

	it("files an unnameable subcategory under its own category, not OTHER", async () => {
		// `Uncategorized` is canonical everywhere, so this is an unfiled DAIRY
		// line rather than a proposal the user never made.
		await confirm(
			receipt("Loja A", [
				line({ rawName: "Coisa lactea", category: "DAIRY", subcategory: "" }),
			]),
		);

		const [row] = await db.select().from(schema.subcategories);
		expect(row).toMatchObject({
			id: "DAIRY:uncategorized",
			name: "Uncategorized",
		});
	});

	it("falls back rather than writing a subcategory with no name in it", async () => {
		await confirm(
			receipt("Loja A", [
				line({ rawName: "Coisa", category: "OTHER", subcategory: "   " }),
			]),
		);

		const [row] = await db.select().from(schema.subcategories);
		expect(row).toMatchObject({ id: "OTHER:uncategorized" });
	});

	it("files one subcategory name under each category that uses it", async () => {
		// Subcategories are scoped by category, so this is two rows by design —
		// the ids differ, and nothing collides.
		await confirm(
			receipt("Loja A", [
				line({ rawName: "Leite", category: "DAIRY", subcategory: "Milk" }),
				line({
					rawName: "Leite de aveia",
					category: "PANTRY",
					subcategory: "Milk",
				}),
			]),
		);

		const rows = await db.select().from(schema.subcategories);
		expect(rows.map((r) => r.id).sort()).toEqual(["DAIRY:milk", "PANTRY:milk"]);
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
					subcategory: "Milk",
					productType: "Whole Milk",
				}),
			]),
			receipt("Loja B", [
				line({
					rawName: "Leite Agros",
					category: "DAIRY",
					subcategory: "Milk",
					productType: "whole milk",
				}),
			]),
		);

		const rows = await db.select().from(schema.productTypes);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			id: "DAIRY:milk:whole-milk",
			name: "Whole Milk",
		});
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
			.where(eq(schema.stores.name, "Loja B"));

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

	it("lets an alias override a later line's own classification", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "BANANA KG",
					category: "PROD",
					subcategory: "Fruits",
					productType: "Banana",
				}),
			]),
			receipt("Loja A", [
				line({
					rawName: "Banana",
					category: "OTHER",
					subcategory: "Misc",
					productType: "Unknown",
				}),
			]),
		);

		const products = await db.select().from(schema.products);
		expect(products).toHaveLength(1);

		const [productType] = await db
			.select()
			.from(schema.productTypes)
			.where(eq(schema.productTypes.id, products[0].productTypeId));
		expect(productType.name).toBe("Banana");

		// The discarded classification is not written as a stray taxonomy row.
		const types = await db.select().from(schema.productTypes);
		expect(types).toHaveLength(1);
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

	it("groups product spend within its subcategory for the Mirror", async () => {
		await confirm(
			receipt("Loja A", [
				line({
					rawName: "BANANA KG",
					subcategory: "Fruits",
					productType: "Banana",
					totalPriceCents: 900,
				}),
				line({
					rawName: "MACA GALA",
					subcategory: "Fruits",
					productType: "Apple",
					totalPriceCents: 100,
				}),
				line({
					rawName: "QUEIJO FLAMENGO",
					category: "DAIRY",
					subcategory: "Cheese",
					productType: "Cheese",
					totalPriceCents: 300,
				}),
			]),
		);

		const rows =
			await receiptsServer.getProductSpendWithinSubcategoryForUserInRange(
				USER_ID,
			);

		const fruits = rows
			.filter((r) => r.subcategoryName === "Fruits")
			.sort((a, b) => b.totalCents - a.totalCents);
		expect(fruits.map((r) => [r.productName, r.totalCents])).toEqual([
			["BANANA KG", 900],
			["MACA GALA", 100],
		]);
		// Two subcategories, kept apart even though both roll up under PROD.
		expect(new Set(rows.map((r) => r.subcategoryName))).toEqual(
			new Set(["Fruits", "Cheese"]),
		);

		const cheese = rows.filter((r) => r.subcategoryName === "Cheese");
		expect(cheese).toEqual([
			expect.objectContaining({
				productName: "QUEIJO FLAMENGO",
				totalCents: 300,
			}),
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

describe("relevance", () => {
	it("stores the receipt's kind and both flags", async () => {
		await confirm({
			store: { name: "Burger Palace", address: null },
			receipt: {
				transactionDate: "2026-08-20",
				totalPaidCents: 1200,
				currency: "EUR",
				receiptKind: "food-service",
				pantryRelevant: false,
				items: [line({ rawName: "Cheeseburger", totalPriceCents: 1200 })],
			},
		});

		const [receipt] = await db.select().from(schema.receipts);
		expect(receipt.receiptKind).toBe("food-service");
		expect(receipt.pantryRelevant).toBe(false);

		const [item] = await db.select().from(schema.receiptItems);
		// The line itself is food, so it stays relevant — the receipt is what
		// was excluded, not the burger.
		expect(item.pantryRelevant).toBe(true);
	});

	it("counts a payload that carries no flags at all", async () => {
		// The review payload is client JSON: an older tab still holding the
		// pre-relevance draft shape must not have its receipt silently dropped
		// out of every insight.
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
		// types exactly which fields are missing, rather than erasing them.
		await confirm(legacy as ExtractedReceipt);

		const [receipt] = await db.select().from(schema.receipts);
		expect(receipt.pantryRelevant).toBe(true);
		expect(receipt.receiptKind).toBeNull();
		const [item] = await db.select().from(schema.receiptItems);
		expect(item.pantryRelevant).toBe(true);
	});

	it("keeps a non-grocery receipt out of the Mirror but in the database", async () => {
		await confirm(
			receipt("Mercearia", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 300,
				}),
			]),
			{
				store: { name: "Burger Palace", address: null },
				receipt: {
					transactionDate: "2026-08-20",
					totalPaidCents: 1200,
					currency: "EUR",
					receiptKind: "food-service",
					pantryRelevant: false,
					items: [
						line({
							rawName: "Cheeseburger",
							subcategory: "Fruits",
							totalPriceCents: 1200,
						}),
					],
				},
			},
		);

		// Still stored in full — this is the receipt "eating out vs cooking at
		// home" will need, so it is flagged rather than refused.
		expect(await db.select().from(schema.receipts)).toHaveLength(2);
		expect(
			(await receiptsServer.getTotalsForUser(USER_ID)).totalSpentCents,
		).toBe(1500);

		const mirror =
			await receiptsServer.getProductSpendWithinSubcategoryForUserInRange(
				USER_ID,
			);
		expect(mirror.map((row) => row.productName)).toEqual(["Banana"]);
		expect(mirror[0].totalCents).toBe(300);
	});

	it("keeps a non-grocery line out of the Mirror but in its receipt", async () => {
		await confirm(
			receipt("Lidl", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 300,
				}),
				line({
					rawName: "Sweater",
					category: "OTHER",
					subcategory: "Miscellaneous",
					productType: "Sweater",
					totalPriceCents: 1999,
					pantryRelevant: false,
				}),
			]),
		);

		// The sweater is a real purchase at a real price and stays on the
		// receipt; it is simply not one of the "kinds" the Mirror counts.
		expect(await db.select().from(schema.receiptItems)).toHaveLength(2);

		const mirror =
			await receiptsServer.getProductSpendWithinSubcategoryForUserInRange(
				USER_ID,
			);
		expect(mirror.map((row) => row.productName)).toEqual(["Banana"]);
	});

	it("filters the subcategory breakdown only when asked", async () => {
		await confirm({
			store: { name: "Burger Palace", address: null },
			receipt: {
				transactionDate: "2026-08-20",
				totalPaidCents: 1200,
				currency: "EUR",
				receiptKind: "food-service",
				pantryRelevant: false,
				items: [
					line({
						rawName: "Cheeseburger",
						category: "PANTRY",
						subcategory: "Snacks",
						totalPriceCents: 1200,
					}),
				],
			},
		});

		// The Subcategories tab is a spend breakdown and shows everything, so
		// it keeps adding up to the Total spent stat beside it...
		const all = await receiptsServer.getSpendingsBySubcategoryForUserInRange(
			USER_ID,
			undefined,
			undefined,
		);
		expect(all.map((row) => row.totalCents)).toEqual([1200]);

		// ...while the opportunity cost, which asks what a household spends on
		// grocery treats, does not annualise a burger into a year of Snacks.
		const pantry = await receiptsServer.getSpendingsBySubcategoryForUserInRange(
			USER_ID,
			undefined,
			undefined,
			{ pantryOnly: true },
		);
		expect(pantry).toEqual([]);
	});
});

describe("dashboard drill-down", () => {
	it("counts distinct subcategories and products per category", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Maçã",
					subcategory: "Fruits",
					totalPriceCents: 120,
				}),
				line({
					rawName: "Alface",
					subcategory: "Salad",
					totalPriceCents: 90,
				}),
			]),
		);

		const [produce] =
			await receiptsServer.getSpendingsByCategoryForUserInRange(USER_ID);
		expect(produce).toMatchObject({
			categoryId: "PROD",
			totalCents: 360,
			subcategoryCount: 2,
		});

		const [fruits, salad] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PROD" },
			);
		expect(fruits).toMatchObject({
			subcategoryName: "Fruits",
			totalCents: 270,
			productCount: 2,
		});
		expect(salad).toMatchObject({
			subcategoryName: "Salad",
			totalCents: 90,
			productCount: 1,
		});
	});

	it("scopes the subcategory breakdown to its parent category", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Milk",
					category: "DAIRY",
					subcategory: "Milk",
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
				{ categoryId: "PROD" },
			);
		expect(produceSubs.map((r) => r.subcategoryName)).toEqual(["Fruits"]);

		const dairySubs =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "DAIRY" },
			);
		expect(dairySubs.map((r) => r.subcategoryName)).toEqual(["Milk"]);
	});

	it("scopes the product breakdown to its parent subcategory", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 150,
				}),
				line({
					rawName: "Alface",
					subcategory: "Salad",
					totalPriceCents: 90,
				}),
			]),
		);

		const [fruits] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PROD" },
			);

		const products = await receiptsServer.getSpendingsByProductForUserInRange(
			USER_ID,
			undefined,
			undefined,
			{ subcategoryId: fruits.subcategoryId },
		);
		expect(products.map((p) => p.name)).toEqual(["Banana"]);
	});

	it("counts the distinct receipts a subcategory appears on", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 150,
				}),
			]),
			receipt("Lidl", [
				line({ rawName: "Maçã", subcategory: "Fruits", totalPriceCents: 120 }),
			]),
		);

		const [fruits] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PROD" },
			);

		await expect(
			receiptsServer.getReceiptCountForSubcategoryInRange(
				USER_ID,
				fruits.subcategoryId,
			),
		).resolves.toBe(2);
	});

	it("labels a subcategory by id, independent of any spend", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 150,
				}),
			]),
		);
		const [fruits] =
			await receiptsServer.getSpendingsBySubcategoryForUserInRange(
				USER_ID,
				undefined,
				undefined,
				{ categoryId: "PROD" },
			);

		await expect(
			receiptsServer.getSubcategoryLabel(fruits.subcategoryId),
		).resolves.toMatchObject({ name: "Fruits", categoryId: "PROD" });

		await expect(
			receiptsServer.getSubcategoryLabel("does-not-exist"),
		).resolves.toBeUndefined();
	});

	it("groups per-product spend by its parent subcategory for the Mirror", async () => {
		await confirm(
			receipt("Continente", [
				line({
					rawName: "Banana",
					subcategory: "Fruits",
					totalPriceCents: 900,
				}),
				line({
					rawName: "Maçã",
					subcategory: "Fruits",
					totalPriceCents: 100,
				}),
				line({
					rawName: "Toalhas",
					category: "CLEANING",
					subcategory: "Paper goods",
					productType: "Paper towels",
					pantryRelevant: false,
					totalPriceCents: 300,
				}),
			]),
		);

		const rows =
			await receiptsServer.getProductSpendWithinSubcategoryForUserInRange(
				USER_ID,
			);

		// Non-grocery lines are left out — the Mirror is a groceries-only reading.
		expect(rows.map((r) => r.productName).sort()).toEqual(["Banana", "Maçã"]);

		const bananaRow = rows.find((r) => r.productName === "Banana");
		expect(bananaRow).toMatchObject({
			subcategoryName: "Fruits",
			totalCents: 900,
		});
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
			store: { name: "Continente" },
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
			store: "Continente",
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
		// The receipt header is all caps; the model title-cased it on the first
		// scan and left it alone on the re-scan. Same purchase all the same.
		await saveOne();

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
		).resolves.toMatchObject({ store: "Continente" });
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
		).resolves.toMatchObject({ store: "Continente" });
	});
});

describe("persisting an extracted receipt", () => {
	it("reuses one store row across a difference in name casing", async () => {
		await confirm(
			receipt("MERCADONA", [line({ rawName: "Banana", totalPriceCents: 150 })]),
			receipt("Mercadona", [line({ rawName: "Apple", totalPriceCents: 200 })]),
		);

		const rows = await db.select().from(schema.stores);
		expect(rows).toHaveLength(1);
		// The first spelling to arrive is the one kept.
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
		expect(row.name).toBe("Pingo Doce");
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
							receiptKind: "grocery",
							pantryRelevant: true,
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
							receiptKind: "grocery",
							pantryRelevant: true,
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
			{ storeName: "Continente", totalCents: 500, receiptCount: 1 },
			{ storeName: "Lidl", totalCents: 2000, receiptCount: 2 },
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

describe("getFirstReceiptDateForUser", () => {
	it("returns the earliest transaction date on record", async () => {
		await confirm(
			{
				store: { name: "Continente", address: null },
				receipt: {
					transactionDate: "2026-08-20",
					totalPaidCents: 150,
					currency: "EUR",
					receiptKind: "grocery",
					pantryRelevant: true,
					items: [line({ rawName: "Banana", totalPriceCents: 150 })],
				},
			},
			{
				store: { name: "Lidl", address: null },
				receipt: {
					transactionDate: "2026-03-01",
					totalPaidCents: 200,
					currency: "EUR",
					receiptKind: "grocery",
					pantryRelevant: true,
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
