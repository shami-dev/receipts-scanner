import { seedDemo } from "../app/lib/demo-data.server";
import { describeDbUrl, resolveDbConfig } from "../db/config";

const REMOTE_FLAG = "--remote";

/**
 * Loads the read-only demo's sample receipts, replacing the demo account's
 * earlier ones. No other account's rows are touched, and it can be run again
 * at any time.
 *
 * Local unless `USE_REMOTE_DB=1`; a remote database also needs `--remote`,
 * like the other scripts that write.
 */
async function main() {
	const { url, isRemote } = resolveDbConfig();
	const target = describeDbUrl(url);

	if (isRemote && !process.argv.slice(2).includes(REMOTE_FLAG)) {
		throw new Error(
			`Refusing to load the demo into the remote database ${target} without ` +
				`${REMOTE_FLAG}. Re-run as: npm run demo:seed -- ${REMOTE_FLAG}`,
		);
	}

	console.log("Loading the demo into:", target);
	const { receiptCount, reviewCount } = await seedDemo();
	console.log(
		`Done. ${receiptCount} saved receipts, ${reviewCount} waiting in To review.`,
	);
}

main().catch((err) => {
	console.error(
		"Loading the demo failed:",
		err instanceof Error ? err.message : err,
	);
	process.exit(1);
});
