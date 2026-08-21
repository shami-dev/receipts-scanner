import "dotenv/config";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

/**
 * Applies pending migrations from ./drizzle.
 *
 * Uses the libSQL driver rather than `drizzle-kit migrate`, which stalls
 * silently against a remote Turso URL when the config declares the `sqlite`
 * dialect. This path works for both a local file and Turso, so local and
 * production are migrated by the same command.
 */
async function main() {
	const url =
		process.env.DB_URL || process.env.DB_FILE_NAME || "file:db/data/local.db";
	const authToken = process.env.DB_AUTH_TOKEN;

	console.log("Migrating:", url.replace(/\/\/.*@/, "//***@"));
	const client = createClient(authToken ? { url, authToken } : { url });
	await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
	console.log("Migrations applied.");
}

main().catch((err) => {
	console.error("Migration failed:", err);
	process.exit(1);
});
