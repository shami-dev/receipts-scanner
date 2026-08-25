import { relations, sql } from "drizzle-orm";
import {
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";

/* =========================
   Better Auth: User
========================= */

export const user = sqliteTable("user", {
	id: text("id").primaryKey(),
	name: text("name"),
	email: text("email").notNull().unique(),
	emailVerified: integer("email_verified", { mode: "boolean" })
		.notNull()
		.default(false),
	image: text("image"),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const userRelations = relations(user, ({ many }) => ({
	receipts: many(receipts),
	sessions: many(session),
	accounts: many(account),
}));

/* =========================
   Better Auth: Session
========================= */

export const session = sqliteTable("session", {
	id: text("id").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	token: text("token").notNull().unique(),
	expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
	ipAddress: text("ip_address"),
	userAgent: text("user_agent"),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const sessionRelations = relations(session, ({ one }) => ({
	user: one(user, {
		fields: [session.userId],
		references: [user.id],
	}),
}));

/* =========================
   Better Auth: Account
========================= */

export const account = sqliteTable(
	"account",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		// Better Auth >= 1.7 requires `issuer` and treats (issuer, accountId) as
		// an account's identity. Providers without an issuer of their own —
		// email/password included — get the synthetic `local:{providerId}`.
		issuer: text("issuer").notNull(),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		accessTokenExpiresAt: integer("access_token_expires_at", {
			mode: "timestamp",
		}),
		refreshTokenExpiresAt: integer("refresh_token_expires_at", {
			mode: "timestamp",
		}),
		scope: text("scope"),
		idToken: text("id_token"),
		password: text("password"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		uniqueIndex("account_issuer_account_id_idx").on(
			table.issuer,
			table.accountId,
		),
	],
);

export const accountRelations = relations(account, ({ one }) => ({
	user: one(user, {
		fields: [account.userId],
		references: [user.id],
	}),
}));

/* =========================
   Better Auth: Verification
========================= */

export const verification = sqliteTable("verification", {
	id: text("id").primaryKey(),
	identifier: text("identifier").notNull(),
	value: text("value").notNull(),
	expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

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
		.references(() => user.id),

	transactionDate: integer("transaction_date", { mode: "timestamp" }).notNull(),

	storeId: text("store_id")
		.notNull()
		.references(() => stores.id),

	totalPaidCents: integer("total_paid_cents").notNull(),
	currency: text("currency").notNull().default("EUR"),

	/**
	 * Cloudinary `public_id` of the source file this receipt was extracted
	 * from. Confirming a receipt used to drop this even though the blob
	 * survives in Cloudinary — kept so a confirmed receipt can be traced back
	 * to (and later re-extracted from) the file it came from.
	 *
	 * Nullable: receipts confirmed before this column existed have no known
	 * source to backfill.
	 */
	sourcePublicId: text("source_public_id"),
	sourceFilename: text("source_filename"),
	sourceContentType: text("source_content_type"),
});

export const receiptsRelations = relations(receipts, ({ one, many }) => ({
	user: one(user, {
		fields: [receipts.userId],
		references: [user.id],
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

/* =========================
   Pending Receipt
========================= */

/**
 * A receipt that has been extracted and stored, but not yet confirmed by the
 * user on `/upload/review`.
 *
 * This lives in the database rather than in a module-level `Map` because
 * `vercelPreset()` spreads requests across lambdas: the process that handled
 * the upload is usually not the one that serves the review page, so an
 * in-memory handoff loses the extraction and the review bounces to
 * `/upload?expired=1`. The PDF itself is not stored here — it is uploaded to
 * Cloudinary first and referenced by `cloudinaryPublicId`, so no request has
 * to carry the buffer.
 */
export const pendingReceipts = sqliteTable(
	"pending_receipts",
	{
		id: text("id").primaryKey(),

		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),

		/** Cloudinary `public_id` of the already-uploaded PDF. */
		cloudinaryPublicId: text("cloudinary_public_id").notNull(),

		filename: text("filename").notNull(),

		/** The detected MIME type of the uploaded file, e.g. "application/pdf". */
		contentType: text("content_type").notNull(),

		/** The OpenAI extraction, as returned to the review page. */
		extracted: text("extracted", { mode: "json" }).notNull(),

		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),

		expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
	},
	(table) => [
		// One pending row per uploaded file per user: re-uploading a PDF whose
		// review was abandoned resumes that row instead of colliding with it.
		uniqueIndex("pending_receipts_user_public_id_idx").on(
			table.userId,
			table.cloudinaryPublicId,
		),
	],
);

export const pendingReceiptsRelations = relations(
	pendingReceipts,
	({ one }) => ({
		user: one(user, {
			fields: [pendingReceipts.userId],
			references: [user.id],
		}),
	}),
);

/* =========================
   Daily Usage
========================= */

/**
 * Per-user, per-day counters for the operations that cost money.
 *
 * Every authenticated upload spends OpenAI tokens and Cloudinary quota, so an
 * unbounded loop is a billing incident rather than a nuisance. The counter is
 * a row rather than an in-memory bucket for the same reason
 * {@link pendingReceipts} is: consecutive requests rarely reach the same
 * lambda, so process state caps nothing.
 *
 * `day` is a UTC `YYYY-MM-DD` string — comparable and sortable as text, which
 * is all the sweep of stale rows needs, and free of any timezone the server
 * happens to run in. Rows for past days are deleted as a user is counted.
 */
export const dailyUsage = sqliteTable(
	"daily_usage",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),

		/** UTC calendar day, `YYYY-MM-DD`. */
		day: text("day").notNull(),

		kind: text("kind", {
			enum: ["receipt_upload", "duplicate_check"],
		}).notNull(),

		count: integer("count").notNull().default(0),
	},
	(table) => [primaryKey({ columns: [table.userId, table.day, table.kind] })],
);

export const dailyUsageRelations = relations(dailyUsage, ({ one }) => ({
	user: one(user, {
		fields: [dailyUsage.userId],
		references: [user.id],
	}),
}));
