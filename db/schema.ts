import { relations, sql } from "drizzle-orm";
import {
	index,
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

export const stores = sqliteTable(
	"stores",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		address: text("address"),
	},
	(table) => [
		// Every save looks its shop up by address first (`resolveStore` in
		// `receipts.server.ts`), then folds the names in JS; without this that
		// read scanned the whole global table.
		index("stores_address_idx").on(table.address),
	],
);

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

/**
 * What an item is, whatever the receipt called it: "Bananas". There are three
 * kinds of row, told apart by `user_id` and the id.
 *
 * - **Listed**: a product on the list in `app/lib/product-list.ts`, under the id
 *   it has there. Created when it is first saved. Its name and place are the
 *   list's: a save brings the row in line with them, and so does
 *   `npm run db:migrate` (`product-list-sync.server.ts`).
 * - **Added**: a product one account added because it wasn't on the list.
 *   `user_id` is that account. Nobody else is ever offered it, nor learns it
 *   from a shared alias, and it goes when the account does.
 * - **Old**: a name the scan or a person came up with before there was a list,
 *   shared by every account. Its id is made of its subcategory's id and its
 *   name, so it has colons in it, which no other id does. Nothing creates one
 *   any more.
 *
 * `app/lib/product-filing.ts` decides which of them an item is.
 */
export const productTypes = sqliteTable(
	"product_types",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		subcategoryId: text("subcategory_id")
			.notNull()
			.references(() => subcategories.id),
		/** The account that added it, or NULL for a listed or an old one. */
		userId: text("user_id").references(() => user.id),
		/**
		 * `subcategoryKey` of an added product's name, NULL on the others: what
		 * makes "Black garlic" and "black  Garlic" one product of an account,
		 * wherever it files them.
		 */
		nameKey: text("name_key"),
	},
	(table) => [
		uniqueIndex("product_types_user_name_idx")
			.on(table.userId, table.nameKey)
			.where(sql`user_id is not null`),
	],
);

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

export const products = sqliteTable(
	"products",
	{
		id: text("id").primaryKey(),
		rawName: text("raw_name").notNull(),
		productTypeId: text("product_type_id")
			.notNull()
			.references(() => productTypes.id),
	},
	(table) => [
		// Ordered to match `productIdFor`'s `raw_name = ? AND
		// product_type_id = ?`, so the whole predicate is answered from the
		// index; nothing indexed this table before, so each lookup during a
		// confirm scanned it end to end. Leading with `raw_name` also serves a
		// lookup by name alone.
		index("products_raw_name_product_type_id_idx").on(
			table.rawName,
			table.productTypeId,
		),
	],
);

export const productsRelations = relations(products, ({ one, many }) => ({
	productType: one(productTypes, {
		fields: [products.productTypeId],
		references: [productTypes.id],
	}),
	receiptItems: many(receiptItems),
	aliases: many(productAliases),
}));

/* =========================
   Product Alias
========================= */

/**
 * The learned map from a normalised receipt string to the product it names.
 *
 * Stores abbreviate the same product differently, and the same store prints it
 * differently across visits — `BANANA`, `Banana kg` and `BANANA KG` are one
 * product. `normalizeProductName` (layer 0) collapses the spellings that are
 * certainly interchangeable; this table (layer 1) records every resolution
 * that survived it, so the first sighting of a string costs a lookup and every
 * later sighting is free and, more importantly, *consistent* — the same string
 * cannot be classified two different ways on two different days.
 *
 * Mostly global, matching `products` / `stores` / `categories`: a product's
 * identity is a property of the retail world, not of a household. First
 * sightings are written global (`user_id` and `store_id` both NULL).
 *
 * Two columns narrow a row's reach, and a row sets at most one of them:
 *
 * - `userId` makes it one account's own fix. A save whose classification
 *   disagrees with what the aliases say writes one (review or edit — see
 *   `persistExtractedReceipts`), so a correction follows that account's later
 *   scans without changing anyone else's.
 * - `storeId` scopes it to one store — the escape hatch for a string that
 *   genuinely means different things in two chains. Nothing writes one yet;
 *   a later merge tool will.
 *
 * Lookups try the account's own row, then the store's, then the global one
 * (`learnedAliasesFor`).
 */
export const productAliases = sqliteTable(
	"product_aliases",
	{
		id: text("id").primaryKey(),

		/** Output of `normalizeProductName` — a lookup key, never displayed. */
		normalizedName: text("normalized_name").notNull(),

		/** The store this alias is scoped to, or NULL for "every store". */
		storeId: text("store_id").references(() => stores.id),

		/** The account whose own fix this is, or NULL for "every account". */
		userId: text("user_id").references(() => user.id),

		productId: text("product_id")
			.notNull()
			.references(() => products.id),

		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		// One partial index per scope because SQLite treats NULLs as distinct
		// in a unique index: a single `(normalized_name, store_id, user_id)`
		// index would happily admit unlimited duplicate global rows for one
		// name, which is exactly the row the fallback lookup depends on being
		// unique.
		uniqueIndex("product_aliases_name_store_idx")
			.on(table.normalizedName, table.storeId)
			.where(sql`store_id is not null`),
		uniqueIndex("product_aliases_name_global_idx")
			.on(table.normalizedName)
			.where(sql`store_id is null and user_id is null`),
		// Leads with `user_id` so it also serves the account-scoped lookup;
		// `upsertOwnAlias` names it as its conflict target.
		uniqueIndex("product_aliases_user_name_idx")
			.on(table.userId, table.normalizedName)
			.where(sql`user_id is not null`),
	],
);

export const productAliasesRelations = relations(productAliases, ({ one }) => ({
	product: one(products, {
		fields: [productAliases.productId],
		references: [products.id],
	}),
	store: one(stores, {
		fields: [productAliases.storeId],
		references: [stores.id],
	}),
	user: one(user, {
		fields: [productAliases.userId],
		references: [user.id],
	}),
}));

/* =========================
   Receipt
========================= */

export const receipts = sqliteTable(
	"receipts",
	{
		id: text("id").primaryKey(),

		userId: text("user_id")
			.notNull()
			.references(() => user.id),

		transactionDate: integer("transaction_date", {
			mode: "timestamp",
		}).notNull(),

		storeId: text("store_id")
			.notNull()
			.references(() => stores.id),

		totalPaidCents: integer("total_paid_cents").notNull(),
		currency: text("currency").notNull().default("EUR"),

		/**
		 * The receipt's bottle/can deposits, net and signed: a charge adds, a
		 * refund voucher subtracts. Kept apart from the lines because a deposit
		 * is neither an item nor spend on one — `total_paid_cents` includes it,
		 * the category and product sums (which read `receipt_items`) don't.
		 *
		 * 0 on a receipt saved before this column existed: its deposit lines, if
		 * any, were saved as Not food items or removed, and nothing backfills
		 * them.
		 */
		depositCents: integer("deposit_cents").notNull().default(0),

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
	},
	(table) => [
		// Every query in `receipts.server.ts` is scoped by user and most also
		// range over the date, so the two together serve both the filter and
		// the range scan. Nothing indexed this table before, which made each
		// dashboard aggregate a full scan.
		index("receipts_user_id_transaction_date_idx").on(
			table.userId,
			table.transactionDate,
		),
	],
);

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
	extractions: many(receiptExtractions),
}));

/* =========================
   Receipt Item
========================= */

export const receiptItems = sqliteTable(
	"receipt_items",
	{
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

		/**
		 * The printed breakdown behind `totalPriceCents`: the pre-discount gross
		 * price, the discount taken off it (`grossPriceCents - discountCents ===
		 * totalPriceCents`), and the tax marker and rate the receipt printed for
		 * this line. `receipt-net-price.ts`'s `toNetLine` used to reduce this away
		 * entirely at the persistence boundary; these columns are what stops that
		 * reduction from being a loss.
		 *
		 * Nullable, not defaulted: a row written before this column existed has no
		 * known breakdown, and `saved-receipt-draft.ts` treats a null the same way
		 * it always treated a saved receipt — gross = total, no discount, tax
		 * unknown — rather than inventing one.
		 */
		grossPriceCents: integer("gross_price_cents"),
		discountCents: integer("discount_cents"),
		taxClass: text("tax_class"),
		taxRatePercent: real("tax_rate_percent"),

		/**
		 * Promotion detail the receipt sometimes prints alongside the discount
		 * above: the shelf price before any promotion, the loyalty-card-specific
		 * slice of the discount, and the discount expressed as a percent. All
		 * optional on the extraction itself — most receipts print none of them —
		 * so null means either "not printed" or "row predates this column",
		 * indistinguishably, same as the fields above.
		 */
		originalUnitPriceCents: integer("original_unit_price_cents"),
		loyaltyDiscountCents: integer("loyalty_discount_cents"),
		discountPercent: real("discount_percent"),

		/**
		 * How the line was priced, and the printed amount behind that pricing —
		 * `"kg"` and the weight for loose produce, `"l"` and the volume for a
		 * drink or fuel sold by the litre, `"pieces"` and the item count
		 * otherwise. Both come straight off the extraction (`canonicalLineSchema`'s
		 * `unit`/`quantity`), distinct from `quantity` below: that column is
		 * already defaulted to `1` when the receipt printed no amount, which is
		 * indistinguishable from a genuine "1". `quantityPrinted` stays `null` in
		 * that case, so a reader that needs to know whether the amount was
		 * actually on the receipt — [[price-history-plan]]'s per-kg unit price,
		 * which must not divide by a guessed weight — can tell the two apart.
		 *
		 * Nullable, not defaulted: a row written before these columns existed has
		 * no known unit, same as the breakdown columns above. The list is the
		 * extraction contract's `UNITS`, spelled out so this file imports no app
		 * code; `db/schema.test.ts` holds the two together. A text column, so a
		 * new unit needs no migration.
		 */
		unit: text("unit", { enum: ["pieces", "kg", "l"] }),
		quantityPrinted: real("quantity_printed"),

		/**
		 * The pack size a person typed for this line ("300 ml", "6 × 1.5 l"), or
		 * `""` when they cleared the one in its name. Null, the usual case, means
		 * nobody did either: the size is then read off the product's name
		 * (`app/lib/pack-size.ts`), which is also how every row written before this
		 * column existed gets one.
		 */
		packSize: text("pack_size"),

		/**
		 * Whether this line is food or drink. This app tracks food only, so a
		 * non-food line (cleaning products, toiletries, homeware) is flagged
		 * `false` — the review screen offers it for removal, and a line the
		 * user keeps anyway stays in the receipt total but out of every food
		 * insight (`pantryOnlyConditions` in `receipts.server.ts`).
		 *
		 * Flag, don't drop; defaults to true so existing rows keep counting.
		 */
		pantryRelevant: integer("pantry_relevant", { mode: "boolean" })
			.notNull()
			.default(true),
	},
	(table) => [
		// The dashboard breakdowns join items to receipts and to products;
		// neither foreign key was indexed, so both sides of every such join
		// scanned the item table.
		index("receipt_items_receipt_id_idx").on(table.receiptId),
		index("receipt_items_product_id_idx").on(table.productId),
	],
);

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
   Receipt Extraction
========================= */

/**
 * How a saved receipt was read: which models and prompts produced it, and what
 * each pass answered before anyone touched it.
 *
 * The saved receipt is what the user left it as after review; this row is what
 * the models said. Side by side they are the "model vs. corrections" record a
 * later model is measured against — so the outputs are the passes' own
 * answers, not the app's post-processed version of them (Pass 2's is from
 * before `validateClassification`).
 *
 * Written in the same batch as the receipt it describes
 * (`persistExtractedReceipts`), and deleted with it. Several rows per receipt
 * are allowed — one per extraction, should a receipt ever be re-read — so
 * nothing here is unique by `receiptId`.
 *
 * The prompt hashes are SHA-256 prefixes, the same form as the bench's
 * `promptHash`; the extraction one is the bench's own (`c94cac838173` for
 * `extract.v1.md`, `fd7b85de4a8f` for `extract.v2.md`). Nothing reads this
 * table yet.
 */
export const receiptExtractions = sqliteTable(
	"receipt_extractions",
	{
		id: text("id").primaryKey(),

		receiptId: text("receipt_id")
			.notNull()
			.references(() => receipts.id, { onDelete: "cascade" }),

		userId: text("user_id")
			.notNull()
			.references(() => user.id),

		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),

		/** Pass 1: the dated model snapshot and its reasoning effort. */
		extractionModel: text("extraction_model").notNull(),
		extractionReasoningEffort: text("extraction_reasoning_effort").notNull(),
		extractionPromptHash: text("extraction_prompt_hash").notNull(),

		/** Pass 2: the dated model snapshot. */
		classificationModel: text("classification_model").notNull(),
		classificationPromptHash: text("classification_prompt_hash").notNull(),

		/** Pass 1's answer, in the wire schema (`openaiReceiptSchema`). */
		extractionOutput: text("extraction_output", { mode: "json" }).notNull(),

		/** Pass 2's answer, as the model gave it. */
		classificationOutput: text("classification_output", {
			mode: "json",
		}).notNull(),

		/** How the file arrived — the pending row's `source`. */
		source: text("source", { enum: ["upload", "email"] }).notNull(),
	},
	(table) => [index("receipt_extractions_receipt_id_idx").on(table.receiptId)],
);

export const receiptExtractionsRelations = relations(
	receiptExtractions,
	({ one }) => ({
		receipt: one(receipts, {
			fields: [receiptExtractions.receiptId],
			references: [receipts.id],
		}),
		user: one(user, {
			fields: [receiptExtractions.userId],
			references: [user.id],
		}),
	}),
);

/* =========================
   Pending Receipt
========================= */

/**
 * A receipt that has been extracted and stored, but not yet confirmed by the
 * user on `/to-review/receipt`.
 *
 * This lives in the database rather than in a module-level `Map` because
 * `vercelPreset()` spreads requests across lambdas: the process that handled
 * the upload is usually not the one that serves the review page, so an
 * in-memory handoff loses the extraction and the review bounces to
 * `/to-review?missing=1`. The PDF itself is not stored here — it is uploaded to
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

		/**
		 * How `extracted` was produced — models, prompt hashes and each pass's
		 * own answer (`ExtractionRecord` in `openai.server.ts`). Kept apart
		 * from `extracted` because that one goes to the browser and comes back
		 * edited; this one never leaves the server, and becomes the saved
		 * receipt's `receipt_extractions` row. Null on a row written before it
		 * existed.
		 */
		extractionRecord: text("extraction_record", { mode: "json" }),

		/**
		 * A review left part-way through with "Review later" — the form's whole
		 * state (`ReceiptDraft` in `receipt-draft.ts`), raw inputs and
		 * hand-added rows included, so reopening it picks up exactly where it
		 * stopped. Kept apart from `extracted`, which stays the models' answer.
		 * Null until a review is first parked.
		 */
		draft: text("draft", { mode: "json" }),

		/**
		 * Delivery URL of a browser-renderable, screen-sized JPEG of the
		 * receipt, shown beside the fields during review.
		 *
		 * Cloudinary's own eager transform, stored rather than composed:
		 * `CLOUDINARY_CLOUD_NAME` is server-only, PDFs are `raw` resources
		 * whose preview is a separate image copy, and HEIC cannot be decoded
		 * by any browser. Nullable because rows written before previews
		 * existed have none, and because a failed transform must not cost the
		 * user their extraction.
		 */
		previewUrl: text("preview_url"),

		/**
		 * How this row came to exist. `"upload"` is the browser flow; `"email"`
		 * is a receipt forwarded to the user's inbound address. Defaults to
		 * `"upload"` so every row written before email intake existed reads as
		 * what it actually was.
		 */
		source: text("source", { enum: ["upload", "email"] })
			.notNull()
			.default("upload"),

		/** The sender's address, for an `"email"`-sourced row. */
		sourceFrom: text("source_from"),

		/** The email's subject line, for an `"email"`-sourced row. */
		sourceSubject: text("source_subject"),

		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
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
   Inbound Address
========================= */

/**
 * A user's private receipts address: `receipts+<token>@<INBOUND_EMAIL_DOMAIN>`.
 *
 * Deliberately not derived from the user's own email — matching the sender's
 * address would let anyone who knows (or guesses) it forward receipts into a
 * stranger's account. One row per user, created lazily on first view of the
 * address card rather than at signup.
 */
export const inboundAddresses = sqliteTable("inbound_addresses", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),

	/** 16-character lowercase base32, unique across all users. */
	token: text("token").notNull().unique(),

	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const inboundAddressesRelations = relations(
	inboundAddresses,
	({ one }) => ({
		user: one(user, {
			fields: [inboundAddresses.userId],
			references: [user.id],
		}),
	}),
);

/* =========================
   Inbound Email
========================= */

/**
 * A record of one email the Resend Inbound webhook delivered.
 *
 * This is not pre-charge tracking state — quota is still spent per attachment
 * via `consumeDailyQuota`, exactly as an upload spends it. It exists so the
 * webhook can answer a retried delivery without re-processing it, and so a
 * failed email (no usable attachment, quota exhausted) can surface in the
 * To review instead of vanishing silently.
 */
export const inboundEmails = sqliteTable(
	"inbound_emails",
	{
		id: text("id").primaryKey(),

		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),

		/** Resend's id for the delivered email — the webhook's idempotency key. */
		providerEmailId: text("provider_email_id").notNull().unique(),

		from: text("from").notNull(),
		subject: text("subject"),

		receivedAt: integer("received_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),

		status: text("status", {
			enum: ["processing", "done", "partial", "failed"],
		})
			.notNull()
			.default("processing"),

		/**
		 * One entry per scanned attachment — a filename plus either the
		 * pending-receipt token it became or the reason it did not — and, on a
		 * failed email, why the email as a whole produced nothing. Shaped by
		 * `InboundEmailResults` in `app/lib/inbound-email.server.ts`; null
		 * while `processing`.
		 */
		results: text("results", { mode: "json" }),

		/** Set by an explicit dismiss on a failed row; unset otherwise. */
		dismissedAt: integer("dismissed_at", { mode: "timestamp" }),

		/**
		 * When the latest run over this email's attachments began — the first
		 * one, or a Retry. What decides that a `processing` row has been
		 * running too long; a row recorded before this existed falls back to
		 * `received_at`.
		 */
		processingStartedAt: integer("processing_started_at", {
			mode: "timestamp",
		}),
	},
	(table) => [index("inbound_emails_user_id_idx").on(table.userId)],
);

export const inboundEmailsRelations = relations(inboundEmails, ({ one }) => ({
	user: one(user, {
		fields: [inboundEmails.userId],
		references: [user.id],
	}),
}));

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

/* =========================
   Auth Rate Limit
========================= */

/**
 * Short-window attempt counters for the signed-out auth forms (sign in, sign
 * up, forgot password), keyed by client IP and by email address.
 *
 * Those forms run better-auth through `auth.api.*` from route actions, which
 * skips better-auth's own limiter — it only runs in its HTTP router, and keeps
 * its buckets in process memory, which caps nothing when consecutive requests
 * land on different lambdas. Same reason {@link dailyUsage} is a table.
 *
 * There is no `userId` here on purpose: the whole point is counting attempts
 * before anyone is signed in, and most keys (a mistyped or guessed email, an
 * IP) belong to no user at all. `key` is a SHA-256 of the bucket name, so no
 * raw IP or email is stored. Rows whose window has passed are swept as new
 * attempts are counted.
 */
export const authRateLimit = sqliteTable(
	"auth_rate_limit",
	{
		key: text("key").primaryKey(),

		/** When the current window opened, in epoch milliseconds. */
		windowStart: integer("window_start").notNull(),

		count: integer("count").notNull().default(0),
	},
	(table) => [index("auth_rate_limit_window_start_idx").on(table.windowStart)],
);

/**
 * "The last batch" the user submitted on `/upload`, so its results survive a
 * page reload instead of living only in the action's ephemeral response.
 *
 * `userId` is the primary key rather than a separate `id`: this is one row
 * per user, upserted whenever a batch completes, not a history log. It lives
 * outside `pending_receipts`' lifecycle on purpose — those rows are deleted
 * on confirm, discard, and 30-day expiry, none of which should erase the
 * record of what a batch scanned.
 */
export const lastUploadBatch = sqliteTable("last_upload_batch", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),

	createdAt: integer("created_at", { mode: "timestamp" }).notNull(),

	/**
	 * `BatchOkEntry[]` — see `app/lib/upload-batch.server.ts`. Still written,
	 * no longer read: what scanned is a review, and reviews are listed from
	 * `pending_receipts` on `/to-review`. Left in place rather than migrated away.
	 */
	ok: text("ok", { mode: "json" }).notNull(),

	/** `BatchFailedEntry[]` — see `app/lib/upload-batch.server.ts`. */
	failed: text("failed", { mode: "json" }).notNull(),

	/** Set by an explicit dismiss; a fresh batch always clears it. */
	dismissedAt: integer("dismissed_at", { mode: "timestamp" }),

	/**
	 * A fresh random id on every upsert — purely a concurrency token, never
	 * shown to the user. `createdAt` has only whole-second precision (this
	 * schema's `timestamp` mode truncates it), so two batches completing in
	 * the same second would be indistinguishable by timestamp alone; this
	 * column is what lets a dismiss request name the exact batch it saw, so a
	 * stale dismiss (an old tab, a race with a fresher batch) is a no-op
	 * instead of clobbering a batch the user never actually viewed.
	 */
	version: text("version").notNull(),
});

export const lastUploadBatchRelations = relations(
	lastUploadBatch,
	({ one }) => ({
		user: one(user, {
			fields: [lastUploadBatch.userId],
			references: [user.id],
		}),
	}),
);
