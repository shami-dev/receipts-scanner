import { readFileSync, rmSync } from "node:fs";
import { describeCount, formatCurrency } from "../app/lib/format";
import {
	listOldProducts,
	type MoveSummary,
	planMove,
} from "../app/lib/product-move.server";
import { formatMoveList, parseMoveList } from "../app/lib/product-move-list";
import {
	applyMove,
	changesNothing,
	parseMoveRecord,
	readStanding,
	type Standing,
	undoMove,
	wasOvertaken,
} from "../app/lib/product-move-write.server";
import {
	CATEGORY_DISPLAY_NAMES,
	isValidCategoryId,
} from "../app/lib/receipt-taxonomy";
import { resolveDbConfig } from "../db/config";
import { checkDatabase, nameDatabase, writeNewFile } from "./database-files";

const REMOTE_FLAG = "--remote";
const APPLY_FLAG = "--apply";
const UNDO_FLAG = "--undo";
const FLAGS = [REMOTE_FLAG, APPLY_FLAG, UNDO_FLAG];
const COMMAND = "npm run db:move-to-product-list --";
/** The same for a remote database, which it only opens when told to twice. */
const REMOTE_COMMAND = `USE_REMOTE_DB=1 ${COMMAND} ${REMOTE_FLAG}`;
/** Gitignored: the lists and undo files hold names from real receipts. */
const DIRECTORY = "db/data/product-list-moves";

async function list(target: string, command: string) {
	const { moves, unusedIds } = await listOldProducts();
	const unusedCount = unusedIds.length;
	if (moves.length === 0 && unusedCount === 0) {
		console.log("Everything is on the product list already. Nothing to do.");
		return;
	}
	const path = writeNewFile(
		DIRECTORY,
		"list-*.txt",
		formatMoveList(moves, unusedIds, target),
	);
	if (moves.length === 0) {
		console.log(
			`Nothing is filed under an old product any more, but ${describeCount(unusedCount, "old product")} ${unusedCount === 1 ? "is" : "are"} still there. Nothing was changed.\n`,
		);
		console.log(`This file removes them:\n  ${path}\n`);
		console.log(`To do that:\n  ${command} ${APPLY_FLAG} "${path}"`);
		return;
	}
	const toDecide = moves.filter(
		({ suggestion }) => suggestion.certainty === "unsure",
	).length;
	console.log(
		`${describeCount(moves.length, "old product")} to move, ${toDecide} of them to decide on. Nothing was changed.\n`,
	);
	console.log(`Check this file, and correct it where it's wrong:\n  ${path}\n`);
	console.log(`Then see what it would change:\n  ${command} "${path}"`);
}

function readText(file: string): string {
	try {
		return readFileSync(file, "utf8");
	} catch (cause) {
		throw new Error(`Couldn't open the file ${file}.`, { cause });
	}
}

/** Prints the text only when there is something to count. */
const say = (count: number, text: string) => {
	if (count > 0) console.log(text);
};

const change = (before: number, after: number): string =>
	`${formatCurrency(before)} → ${formatCurrency(after)} (${after > before ? "+" : ""}${formatCurrency(after - before)})`;

function printFood(food: MoveSummary["food"]) {
	const print = (title: string, changes: MoveSummary["food"]["in"]) => {
		say(changes.length, `  ${title}:`);
		for (const { name, itemCount, totalCents } of changes)
			console.log(
				`    ${name} (${describeCount(itemCount, "item")}, ${formatCurrency(totalCents)})`,
			);
	};
	if (food.in.length + food.out.length === 0) {
		console.log("The food totals stay the same.");
		return;
	}
	console.log(`Food totals: ${change(food.beforeCents, food.afterCents)}`);
	print("Now counted as food", food.in);
	print("No longer counted as food", food.out);
}

function printLeftOut({ leftOut, goneCount }: MoveSummary) {
	say(leftOut.length, "\nLeft out. A new list has them as they are now:");
	for (const { name, reason } of leftOut) console.log(`  ${name}: ${reason}`);
	say(
		goneCount,
		`\n${describeCount(goneCount, "product")} in the file ${goneCount === 1 ? "isn't" : "aren't"} old any more, so there was nothing to move.`,
	);
}

function printSummary(summary: MoveSummary) {
	const are = (n: number) => (n === 1 ? "is" : "are");
	const { itemCount, learnedCount, reviewCount, addedCount } = summary;
	console.log(
		`  ${describeCount(itemCount, "item")}, ${describeCount(learnedCount, "learned name")} and ${describeCount(reviewCount, "receipt")} in To review move`,
	);
	say(
		addedCount,
		`  ${describeCount(addedCount, "product")} ${are(addedCount)} added, for ${describeCount(summary.addedAccountCount, "account")}`,
	);
	say(
		summary.forgottenCount,
		`  ${describeCount(summary.forgottenCount, "shared learned name")} ${are(summary.forgottenCount)} removed, as no listed product fits`,
	);
	say(
		summary.removedCount,
		`  ${describeCount(summary.removedCount, "old product")} ${are(summary.removedCount)} removed`,
	);
	say(
		summary.ownItemCount,
		`  ${describeCount(summary.ownItemCount, "item")} of those ${summary.ownItemCount === 1 ? "goes" : "go"} to a product their account added by the same name, and not where the file says`,
	);

	if (summary.categories.length === 0) {
		console.log("\nThe totals by category stay the same.");
	} else {
		console.log("\nTotals by category, all accounts together:");
		const rows = summary.categories.map((each) => ({
			name: isValidCategoryId(each.categoryId)
				? CATEGORY_DISPLAY_NAMES[each.categoryId]
				: each.categoryId,
			text: change(each.beforeCents, each.afterCents),
		}));
		const width = Math.max(...rows.map(({ name }) => name.length));
		for (const { name, text } of rows)
			console.log(`  ${name.padEnd(width)}  ${text}`);
	}
	printFood(summary.food);

	printLeftOut(summary);
	const others = summary.stayingCount;
	say(
		others,
		`\n${describeCount(others, "old product")} ${others === 1 ? "stays" : "stay"} as ${others === 1 ? "it is" : "they are"}.`,
	);
}

/** Applies a plan, and finds out how it ended if the answer never came. */
async function applyOrExplain(
	plan: Parameters<typeof applyMove>[0],
	undoFile: string,
) {
	try {
		await applyMove(plan);
	} catch (error) {
		if (wasOvertaken(error)) {
			rmSync(undoFile);
			throw new Error(
				"Someone saved something at the same moment. Nothing was changed. Run it again.",
				{ cause: error },
			);
		}
		let standing: Standing;
		try {
			standing = await readStanding(plan.record);
		} catch {
			throw new Error(
				`Couldn't tell whether it went through. It's all or nothing, so make a new list to see. The undo file is safe to use either way:\n  ${undoFile}`,
				{ cause: error },
			);
		}
		if (standing.isMoved) return;
		rmSync(undoFile);
		throw new Error("Nothing was changed. Run it again.", { cause: error });
	}
}

async function move(
	file: string,
	{
		target,
		command,
		applying,
	}: { target: string; command: string; applying: boolean },
) {
	const checked = parseMoveList(readText(file));
	checkDatabase(checked.database, target);
	const plan = await planMove(checked);
	if (changesNothing(plan.record)) {
		console.log("Nothing in this file is left to move. Nothing was changed.");
		printLeftOut(plan.summary);
		return;
	}
	if (!applying) {
		console.log("This is what would change. Nothing was changed yet.");
		printSummary(plan.summary);
		console.log(`\nTo change it:\n  ${command} ${APPLY_FLAG} "${file}"`);
		return;
	}
	// Written before anything else, so there is a way back however it ends.
	const undoFile = writeNewFile(
		DIRECTORY,
		"undo-*.json",
		JSON.stringify(plan.record, null, "\t"),
	);
	await applyOrExplain(plan, undoFile);
	console.log("Done. This is what changed.");
	printSummary(plan.summary);
	console.log(
		"\nReload the app wherever it's open: a page from before would save the old names again.",
	);
	console.log(
		`\nTo undo it (keep that file):\n  ${command} ${UNDO_FLAG} "${undoFile}"`,
	);
}

function printUndone({ notBack, stillThere }: Standing) {
	const { items, aliases, reviewCount, products } = notBack;
	const lines = [
		...items.map(
			({ name, count, of }) =>
				`  ${name}: ${count} of ${describeCount(of, "item")}`,
		),
		...(aliases.length > 0 ? [`  Learned names: ${aliases.join(", ")}`] : []),
		...(reviewCount > 0
			? [`  ${describeCount(reviewCount, "receipt")} in To review`]
			: []),
		...(products.length > 0 ? [`  Products: ${products.join(", ")}`] : []),
	];
	if (lines.length === 0 && stillThere.length === 0) {
		console.log("Done. Everything is back as it was.");
		return;
	}
	console.log("Done. The rest is back as it was.");
	say(
		lines.length,
		`\nChanged or deleted since, so not put back:\n${lines.join("\n")}`,
	);
	say(
		items.length,
		"Saving an edited receipt makes all of its items new, so they all count as changed.",
	);
	say(
		stillThere.length,
		`\nAdded by the move and in use, so still there:\n  ${stillThere.join(", ")}`,
	);
}

async function undo(file: string, target: string) {
	const record = parseMoveRecord(readText(file));
	checkDatabase(record.database, target);
	if (!(await readStanding(record)).isMoved) {
		console.log("There is nothing left to undo. Nothing was changed.");
		return;
	}
	try {
		await undoMove(record);
	} catch (cause) {
		throw new Error(
			"Couldn't tell whether it went through. Run it again: twice is no different from once.",
			{ cause },
		);
	}
	printUndone(await readStanding(record));
}

/**
 * Moves what was saved before there was a product list onto it, in steps. With
 * no file it writes one that says where each old product goes. With that file,
 * checked by hand, it says what would change, and `--apply` changes it.
 * `--undo` with the file that leaves puts it all back.
 *
 * Local unless `USE_REMOTE_DB=1`; a remote database also needs `--remote`,
 * even to list, as the names come from real receipts.
 */
async function main() {
	const config = resolveDbConfig();
	const { isRemote } = config;
	const target = nameDatabase(config);
	const args = process.argv.slice(2);

	const applying = args.includes(APPLY_FLAG);
	const undoing = args.includes(UNDO_FLAG);
	const files = args.filter((arg) => !arg.startsWith("-"));
	const isUnclear =
		args.some((arg) => arg.startsWith("-") && !FLAGS.includes(arg)) ||
		files.length > 1 ||
		(applying && undoing) ||
		((applying || undoing) && files.length === 0);
	if (isUnclear)
		throw new Error(
			`Use: ${COMMAND} [list | ${APPLY_FLAG} list | ${UNDO_FLAG} undo file]`,
		);

	if (isRemote && !args.includes(REMOTE_FLAG)) {
		throw new Error(
			`Refusing to open the remote database ${target} without ` +
				`${REMOTE_FLAG}. Re-run as: ${[REMOTE_COMMAND, ...args].join(" ")}`,
		);
	}

	console.log(`Products in: ${target}\n`);
	const command = isRemote ? REMOTE_COMMAND : COMMAND;
	const [file] = files;
	if (file === undefined) await list(target, command);
	else if (undoing) await undo(file, target);
	else await move(file, { target, command, applying });
}

/** The messages of an error and of what caused it, the outermost first. */
function messagesOf(error: unknown): string[] {
	const messages: string[] = [];
	for (let at = error; at instanceof Error; at = at.cause)
		messages.push(at.message);
	return messages.length > 0 ? messages : [String(error)];
}

main().catch((err) => {
	const [message, ...causes] = messagesOf(err);
	const all = [message, ...causes].join("\n");
	if (/no such (column|table)/.test(all)) {
		console.error(
			"Couldn't move the products. The database isn't up to date. Run npm run db:migrate first.",
		);
	} else {
		console.error(`Couldn't move the products. ${message}`);
		if (causes.length > 0) console.error(`  (${causes.join(": ")})`);
	}
	process.exit(1);
});
