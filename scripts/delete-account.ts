// First, and on its own: it loads `.env`, which the app modules below read as
// soon as they are imported.
import "../db/config";
import { eq } from "drizzle-orm";
import {
	deleteAccount,
	summarizeAccount,
} from "../app/lib/account-deletion.server";
import { normalizeEmail } from "../app/lib/auth-rate-limit.server";
import { describeError } from "../app/lib/describe-error";
import { db, schema } from "../db";
import { describeDbUrl, resolveDbConfig } from "../db/config";

const REMOTE_FLAG = "--remote";
const DELETE_FLAG = "--delete";
const FILES_GONE_FLAG = "--files-gone";
const FLAGS = [REMOTE_FLAG, DELETE_FLAG, FILES_GONE_FLAG];
const COMMAND = "npm run account:delete --";

/**
 * Points file storage at the account that belongs to the remote database.
 *
 * `.env` holds the dev storage keys, so without this a remote run would delete
 * the rows and look for the files in the wrong place. Named apart from the
 * app's own variables, so nothing else ever picks them up.
 */
function pointAtRemoteFileStorage() {
	for (const name of ["CLOUD_NAME", "API_KEY", "API_SECRET"]) {
		const value = process.env[`REMOTE_CLOUDINARY_${name}`]?.trim();
		if (!value) {
			throw new Error(
				`Set REMOTE_CLOUDINARY_${name} in .env.remote: the files have to be deleted from the same place the remote database's receipts were stored.`,
			);
		}
		process.env[`CLOUDINARY_${name}`] = value;
	}
	// `assertNotProductionCloud` refuses the production cloud anywhere else.
	// Reaching it is the point here, and only with `--remote`.
	process.env.VERCEL_ENV = "production";
}

/** An email finds its account; anything else is taken as a user id. */
async function findUserId(who: string): Promise<string> {
	if (!who.includes("@")) return who;
	const found = await db.query.user.findFirst({
		columns: { id: true },
		where: eq(schema.user.email, normalizeEmail(who)),
	});
	if (!found) throw new Error(`No account with the email ${who}.`);
	return found.id;
}

/**
 * Deletes one account and everything tied to it: for a request that came by
 * email, or to finish a deletion that left files behind (pass the user id from
 * the log, as the account itself is gone by then).
 *
 * Only shows what it would delete unless given `--delete`. Local unless
 * `USE_REMOTE_DB=1`; a remote database also needs `--remote`, even to look.
 */
async function main() {
	const { url, isRemote } = resolveDbConfig();
	const target = describeDbUrl(url);
	const args = process.argv.slice(2);
	const [who, ...extra] = args.filter((arg) => !arg.startsWith("-"));
	const unknown = args.find(
		(arg) => arg.startsWith("-") && !FLAGS.includes(arg),
	);
	if (!who || extra.length > 0 || unknown) {
		throw new Error(`Use: ${COMMAND} <email or user id> [${DELETE_FLAG}]`);
	}
	// Without the opt-in this would quietly delete from the local database.
	if (!isRemote && args.includes(REMOTE_FLAG)) {
		throw new Error(
			`${REMOTE_FLAG} needs USE_REMOTE_DB=1 in front. This is the local database ${target}.`,
		);
	}
	const command = `${isRemote ? "USE_REMOTE_DB=1 " : ""}${COMMAND}`;
	if (isRemote) {
		if (!args.includes(REMOTE_FLAG)) {
			throw new Error(
				`Refusing to open the remote database ${target} without ` +
					`${REMOTE_FLAG}. Re-run as: ${command} ${[...args, REMOTE_FLAG].join(" ")}`,
			);
		}
		pointAtRemoteFileStorage();
	}

	const userId = await findUserId(who);
	const found = await summarizeAccount(userId);
	console.log("Database:", target);
	console.log("File storage:", process.env.CLOUDINARY_CLOUD_NAME);
	console.log("Account:", found.email ?? "none with this id", `(${userId})`);
	console.log("Saved receipts:", found.receipts);
	console.log("Waiting in To review:", found.toReview);
	console.log("Forwarded emails:", found.emails);
	console.log("Stored files:", found.storedFiles);

	if (found.filesMissing && !args.includes(FILES_GONE_FLAG)) {
		throw new Error(
			`This account has receipts, but this storage has none of their files. ` +
				`Check that it is the right one. If an earlier run already deleted ` +
				`them, add ${FILES_GONE_FLAG}.`,
		);
	}

	if (!args.includes(DELETE_FLAG)) {
		console.log(
			`\nNothing was deleted. To delete all of it for good:\n  ${command} ${[...args, DELETE_FLAG].join(" ")}`,
		);
		return;
	}

	const { filesLeft } = await deleteAccount(userId);
	if (filesLeft) {
		throw new Error(
			`The account is gone, but the last check for files failed. Run again: ${command} ${userId} ${args.filter((arg) => arg.startsWith("-")).join(" ")}`,
		);
	}
	console.log("\nDone. The account, its rows and its files are deleted.");
}

main().catch((err) => {
	// Never the raw error: a storage one carries the account's secret.
	console.error("Deleting the account failed:", describeError(err));
	process.exit(1);
});
