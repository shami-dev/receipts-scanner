import "dotenv/config";
import { db, schema } from "../db";

const {
	receiptItems,
	receipts,
	session,
	account,
	products,
	productTypes,
	subcategories,
	verification,
	categories,
	stores,
	user,
} = schema;

/**
 * Full DB reset: deletes all data from app + auth tables in FK-safe order.
 * Uses DB_URL / DB_FILE_NAME and DB_AUTH_TOKEN from env (local .env or production).
 */
async function purgeDb() {
	const target = process.env.DB_AUTH_TOKEN
		? process.env.DB_URL
		: (process.env.DB_FILE_NAME ?? "file:db/data/local.db");
	console.log("Purging database:", target?.replace(/\/\/.*@/, "//***@"));

	// Delete in dependency order (children first)
	await db.delete(receiptItems);
	console.log("  deleted receipt_items");
	await db.delete(receipts);
	console.log("  deleted receipts");
	await db.delete(session);
	console.log("  deleted session");
	await db.delete(account);
	console.log("  deleted account");
	await db.delete(products);
	console.log("  deleted products");
	await db.delete(productTypes);
	console.log("  deleted product_types");
	await db.delete(subcategories);
	console.log("  deleted subcategories");
	await db.delete(verification);
	console.log("  deleted verification");
	await db.delete(categories);
	console.log("  deleted categories");
	await db.delete(stores);
	console.log("  deleted stores");
	await db.delete(user);
	console.log("  deleted user");

	console.log("Done. Database fully reset.");
}

purgeDb().catch((err) => {
	console.error("Purge failed:", err);
	process.exit(1);
});
