import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { describeDbUrl, resolveDbConfig } from "../db/config";

/**
 * Applies pending migrations from ./drizzle.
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
	console.log("Migrations applied.");
}

main().catch((err) => {
	console.error("Migration failed:", err);
	process.exit(1);
});
