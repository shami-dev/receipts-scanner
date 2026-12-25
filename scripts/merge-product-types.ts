import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	applyProductTypeMerge,
	findSimilarProductTypes,
	parseMergeRecord,
	planProductTypeMerge,
	undoProductTypeMerge,
} from "../app/lib/product-type-merge.server";
import {
	formatMergeList,
	parseMergeList,
} from "../app/lib/product-type-merge-list";
import { type DbConfig, describeDbUrl, resolveDbConfig } from "../db/config";

const REMOTE_FLAG = "--remote";
const UNDO_FLAG = "--undo";
const COMMAND = "npm run db:merge-product-types --";
/** Gitignored: the lists and records hold names from real receipts. */
const DIRECTORY = "db/data/product-type-merges";

/**
 * Names the database in full, as the files are only good for that one: a local
 * path is the same text in every checkout. Without its query, which can hold a
 * token.
 */
function nameDatabase({ url, isRemote }: DbConfig): string {
	const [base] = describeDbUrl(url).split("?");
	return isRemote ? base : `file:${resolve(base.replace(/^file:/, ""))}`;
}

/** Writes a new file, never over an earlier one, and returns its path. */
function writeNewFile(name: string, content: string): string {
	mkdirSync(DIRECTORY, { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const path = resolve(join(DIRECTORY, name.replace("*", stamp)));
	writeFileSync(path, content, { flag: "wx" });
	return path;
}

function checkDatabase(database: string, target: string) {
	if (database !== target)
		throw new Error(`That file is for ${database}, but this is ${target}.`);
}

async function list(target: string, remote: string) {
	const pairs = await findSimilarProductTypes();
	if (pairs.length === 0) {
		console.log("No similar product types. Nothing to merge.");
		return;
	}
	const text = formatMergeList(pairs, target);
	const path = writeNewFile("similar-*.txt", text);
	console.log(`\n${text}\nNothing was changed. Mark the pairs to merge in:`);
	console.log(`  ${path}\nThen run:\n  ${COMMAND} "${path}"${remote}`);
}

async function merge(file: string, target: string, remote: string) {
	const { database, merges } = parseMergeList(readFileSync(file, "utf8"));
	checkDatabase(database, target);
	if (merges.length === 0) {
		console.log("No pair is marked with [x]. Nothing was changed.");
		return;
	}
	const record = await planProductTypeMerge(merges, target);
	// Written before the merge, so there is a way back however it ends.
	const path = writeNewFile("undo-*.json", JSON.stringify(record, null, "\t"));
	await applyProductTypeMerge(record);
	for (const { from, to } of record.merges)
		console.log(`Merged ${from.name} into ${to.name}`);
	console.log(
		"A review parked before this still has the old name until saved.",
	);
	console.log(
		`To undo (keep that file):\n  ${COMMAND} ${UNDO_FLAG} "${path}"${remote}`,
	);
}

async function undo(file: string, target: string) {
	const record = parseMergeRecord(readFileSync(file, "utf8"));
	checkDatabase(record.database, target);
	for (const { from, to, itemsBefore, itemsNow } of await undoProductTypeMerge(
		record,
	)) {
		console.log(
			`Split ${from} from ${to}. Items: ${itemsNow}, before the merge: ${itemsBefore}.`,
		);
		if (itemsNow < itemsBefore)
			console.log(
				`  The others were changed or deleted since. Any still saved as ${to} stay there.`,
			);
	}
}

/**
 * Merges product types saved under two spellings, in two steps: with no file it
 * only lists the similar ones; with that list, marked by hand, it merges the
 * marked pairs. `--undo` with the record it leaves puts a merge back.
 *
 * Local unless `USE_REMOTE_DB=1`; a remote database also needs `--remote`,
 * even to list, as the names come from real receipts.
 */
async function main() {
	const config = resolveDbConfig();
	const { isRemote } = config;
	const target = nameDatabase(config);
	const args = process.argv.slice(2);

	const unknown = args.find(
		(arg) => arg.startsWith("-") && ![REMOTE_FLAG, UNDO_FLAG].includes(arg),
	);
	const files = args.filter((arg) => !arg.startsWith("-"));
	const undoing = args.includes(UNDO_FLAG);
	if (unknown || files.length > 1 || (undoing && files.length === 0))
		throw new Error(`Use: ${COMMAND} [marked list | ${UNDO_FLAG} record]`);

	if (isRemote && !args.includes(REMOTE_FLAG)) {
		throw new Error(
			`Refusing to open the remote database ${target} without ` +
				`${REMOTE_FLAG}. Re-run as: ${COMMAND} ${[...args, REMOTE_FLAG].join(" ")}`,
		);
	}

	console.log("Product types in:", target);
	const remote = isRemote ? ` ${REMOTE_FLAG}` : "";
	const [file] = files;
	if (file === undefined) await list(target, remote);
	else if (undoing) await undo(file, target);
	else await merge(file, target, remote);
}

main().catch((err) => {
	console.error(
		"Merging product types failed:",
		err instanceof Error ? err.message : err,
		err instanceof Error && err.cause ? err.cause : "",
	);
	process.exit(1);
});
