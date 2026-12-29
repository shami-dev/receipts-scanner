import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type DbConfig, describeDbUrl } from "../db/config";

/**
 * The files a command leaves for a person to check, and to undo it with. They
 * hold names from real receipts, so each command's folder is in `.gitignore`.
 */

/**
 * Names the database in full, as the files are only good for that one: a local
 * path is the same text in every checkout. Without its query, which can hold a
 * token.
 */
export function nameDatabase({ url, isRemote }: DbConfig): string {
	const [base] = describeDbUrl(url).split("?");
	return isRemote ? base : `file:${resolve(base.replace(/^file:/, ""))}`;
}

/**
 * Writes a new file, never over an earlier one, and returns its path. The `*`
 * in the name becomes the time.
 */
export function writeNewFile(
	directory: string,
	name: string,
	content: string,
): string {
	mkdirSync(directory, { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const path = resolve(join(directory, name.replace("*", stamp)));
	writeFileSync(path, content, { flag: "wx" });
	return path;
}

export function checkDatabase(database: string, target: string) {
	if (database !== target)
		throw new Error(`That file is for ${database}, but this is ${target}.`);
}
