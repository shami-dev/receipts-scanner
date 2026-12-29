import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { syncProductList } from "../app/lib/product-list-sync.server";
import { describeDbUrl, resolveDbConfig } from "../db/config";

/**
 * Applies pending migrations from ./drizzle, then brings the saved products in
 * line with the product list (`app/lib/product-list.ts`), which is code and has
 * no migration of its own.
 *
 * Uses the libSQL driver rather than `drizzle-kit migrate`, which stalls
 * silently against a remote Turso URL when the config declares the `sqlite`
 * dialect. This path works for both a local file and Turso, so local and
 * production are migrated by the same command — the target comes from
 * `resolveDbConfig`, so migrating Turso needs `USE_REMOTE_DB=1`.
 */
async function main() {
	const { url, authToken } = resolveDbConfig();

	console.log("Migrating:", describeDbUrl(url));
	const client = createClient(authToken ? { url, authToken } : { url });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	client.close();
	console.log("Migrations applied.");

	const changed = await syncProductList();
	if (changed > 0) {
		console.log(`Listed products renamed or moved: ${changed}.`);
	}
}

main().catch((err) => {
	console.error("Migration failed:", err);
	process.exit(1);
});
