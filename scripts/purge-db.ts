import { db, schema } from "../db";
import { describeDbUrl, resolveDbConfig } from "../db/config";

const {
	receiptItems,
	receipts,
	session,
	account,
	productAliases,
	products,
	productTypes,
	subcategories,
	verification,
	categories,
	stores,
	user,
} = schema;

const REMOTE_FLAG = "--remote";

/**
 * Full DB reset: deletes all data from app + auth tables in FK-safe order.
 *
 * The target comes from `resolveDbConfig`, so in development this is the local
 * file unless `USE_REMOTE_DB=1`. Wiping a remote database additionally requires
 * `--remote` on the command line: the opt-in that makes Turso *reachable* must
 * not by itself make it *erasable*.
 */
async function purgeDb() {
	const { url, isRemote } = resolveDbConfig();
	const target = describeDbUrl(url);

	if (isRemote && !process.argv.slice(2).includes(REMOTE_FLAG)) {
		throw new Error(
			`Refusing to purge the remote database ${target} without ` +
				`${REMOTE_FLAG}. Re-run as: npm run db:purge -- ${REMOTE_FLAG}`,
		);
	}

	console.log("Purging database:", target);

	// Delete in dependency order (children first)
	await db.delete(receiptItems);
	console.log("  deleted receipt_items");
	await db.delete(receipts);
	console.log("  deleted receipts");
	await db.delete(session);
	console.log("  deleted session");
	await db.delete(account);
	console.log("  deleted account");
	// Before `products`: an alias row references the product it resolves to.
	await db.delete(productAliases);
	console.log("  deleted product_aliases");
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
	console.error("Purge failed:", err instanceof Error ? err.message : err);
	process.exit(1);
});
