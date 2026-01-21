import { relations, sql } from "drizzle-orm";
import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

/* =========================
   User
========================= */

export const users = sqliteTable("users", {
	id: text("id").primaryKey(),
	email: text("email").notNull().unique(),
	name: text("name"),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const usersRelations = relations(users, ({ many }) => ({
	receipts: many(receipts),
}));

/* =========================
   Store
========================= */

export const stores = sqliteTable("stores", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	address: text("address"),
});

export const storesRelations = relations(stores, ({ many }) => ({
	receipts: many(receipts),
}));

/* =========================
   Category
========================= */

export const categories = sqliteTable("categories", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
});

export const categoriesRelations = relations(categories, ({ many }) => ({
	subcategories: many(subcategories),
}));

/* =========================
   Subcategory
========================= */

export const subcategories = sqliteTable("subcategories", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	categoryId: text("category_id")
		.notNull()
		.references(() => categories.id),
});

export const subcategoriesRelations = relations(
	subcategories,
	({ one, many }) => ({
		category: one(categories, {
			fields: [subcategories.categoryId],
			references: [categories.id],
		}),
		productTypes: many(productTypes),
	}),
);

/* =========================
   Product Type
========================= */

export const productTypes = sqliteTable("product_types", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	subcategoryId: text("subcategory_id")
		.notNull()
		.references(() => subcategories.id),
});

export const productTypesRelations = relations(
	productTypes,
	({ one, many }) => ({
		subcategory: one(subcategories, {
			fields: [productTypes.subcategoryId],
			references: [subcategories.id],
		}),
		products: many(products),
	}),
);

/* =========================
   Product
========================= */

export const products = sqliteTable("products", {
	id: text("id").primaryKey(),
	rawName: text("raw_name").notNull(),
	productTypeId: text("product_type_id")
		.notNull()
		.references(() => productTypes.id),
});

export const productsRelations = relations(products, ({ one, many }) => ({
	productType: one(productTypes, {
		fields: [products.productTypeId],
		references: [productTypes.id],
	}),
	receiptItems: many(receiptItems),
}));

/* =========================
   Receipt
========================= */

export const receipts = sqliteTable("receipts", {
	id: text("id").primaryKey(),

	userId: text("user_id")
		.notNull()
		.references(() => users.id),

	transactionDate: integer("transaction_date", { mode: "timestamp" })
		.notNull(),

	storeId: text("store_id")
		.notNull()
		.references(() => stores.id),

	totalPaidCents: integer("total_paid_cents").notNull(),
	currency: text("currency").notNull().default("EUR"),
});

export const receiptsRelations = relations(receipts, ({ one, many }) => ({
	user: one(users, {
		fields: [receipts.userId],
		references: [users.id],
	}),
	store: one(stores, {
		fields: [receipts.storeId],
		references: [stores.id],
	}),
	items: many(receiptItems),
}));

/* =========================
   Receipt Item
========================= */

export const receiptItems = sqliteTable("receipt_items", {
	id: text("id").primaryKey(),

	receiptId: text("receipt_id")
		.notNull()
		.references(() => receipts.id),

	productId: text("product_id")
		.notNull()
		.references(() => products.id),

	quantity: real("quantity").notNull(),
	unitPriceCents: integer("unit_price_cents").notNull(),
	totalPriceCents: integer("total_price_cents").notNull(),
});

export const receiptItemsRelations = relations(receiptItems, ({ one }) => ({
	receipt: one(receipts, {
		fields: [receiptItems.receiptId],
		references: [receipts.id],
	}),
	product: one(products, {
		fields: [receiptItems.productId],
		references: [products.id],
	}),
}));
