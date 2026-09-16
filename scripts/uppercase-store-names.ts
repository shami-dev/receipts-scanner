import { eq } from "drizzle-orm";
import { canonicalStoreName } from "../app/lib/store-name";
import { db, schema } from "../db";
import { describeDbUrl, resolveDbConfig } from "../db/config";

const REMOTE_FLAG = "--remote";

/**
 * One-time backfill: uppercases every `stores.name`, matching the casing
 * `findOrCreateStore`/`createReceiptDraft` now apply to every new store on
 * write. Existing rows were written before that, in whatever case the model
 * or a manual correction happened to use — two rows for one chain that
 * differ only by case (e.g. `Lidl` / `LIDL`) fold into the same text after
 * this runs, which is what `getSpendingByStoreForUserInRange`'s SQL
 * `groupBy(stores.name)` needs to stop over-counting a chain's branches on
 * the dashboard.
 *
 * Does not merge `stores` rows — two rows can keep the same `name` text with
 * different `id`s, and every query that cares about identity already goes
 * through `findOrCreateStore`'s case-insensitive match, not the raw column.
 */
async function uppercaseStoreNames() {
	const { url, isRemote } = resolveDbConfig();
	const target = describeDbUrl(url);

	if (isRemote && !process.argv.slice(2).includes(REMOTE_FLAG)) {
		throw new Error(
			`Refusing to update the remote database ${target} without ` +
				`${REMOTE_FLAG}. Re-run as: npm run db:uppercase-store-names -- ${REMOTE_FLAG}`,
		);
	}

	console.log("Uppercasing store names in:", target);

	const rows = await db
		.select({ id: schema.stores.id, name: schema.stores.name })
		.from(schema.stores);

	let updated = 0;
	for (const row of rows) {
		const canonical = canonicalStoreName(row.name);
		if (canonical === row.name) continue;
		await db
			.update(schema.stores)
			.set({ name: canonical })
			.where(eq(schema.stores.id, row.id));
		updated++;
	}

	console.log(`Done. ${updated} of ${rows.length} store rows updated.`);
}

uppercaseStoreNames().catch((err) => {
	console.error(
		"Uppercase backfill failed:",
		err instanceof Error ? err.message : err,
	);
	process.exit(1);
});
