/**
 * The list `npm run db:merge-product-types` writes: similar product types, one
 * pair at a time, for a person to mark. Plain text, as it is read and edited by
 * hand. The mark and the arrow decide a merge; the names have to match the ids
 * under them, so an edit that would merge something else is refused.
 */

import { tidyProductType } from "~/lib/product-type-match";

/** A saved product type and how much it is used. */
export interface ProductTypeUse {
	id: string;
	name: string;
	/** "Fruit & Vegetables / Fresh Fruit" */
	place: string;
	itemCount: number;
	accountCount: number;
}

/** Two names that look like one: `from` would be filed under `to`. */
export interface SimilarProductTypes {
	from: ProductTypeUse;
	to: ProductTypeUse;
}

/** One merge a person marked. */
export interface ProductTypeMerge {
	fromId: string;
	fromName: string;
	toId: string;
	toName: string;
}

const DATABASE_LINE = "Database: ";

const UNMARKED = /^\s*\[\s*\]/;
const USE = String.raw`(.+) \(\d+ items?, \d+ accounts?\)`;
const MARKED = new RegExp(
	String.raw`^\s*\[\s*x\s*\]\s*${USE} (->|<-) ${USE}\s*$`,
	"i",
);
const IDS = /^\s*ids: (\S+) (\S+)\s*$/;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

function describeUse({ name, itemCount, accountCount }: ProductTypeUse) {
	return `${tidyProductType(name)} (${count(itemCount, "item")}, ${count(accountCount, "account")})`;
}

/** Writes the list, with nothing marked. */
export function formatMergeList(
	pairs: SimilarProductTypes[],
	database: string,
): string {
	const lines = [
		"Similar product types",
		`${DATABASE_LINE}${database}`,
		"",
		"To merge a pair, put an x between its brackets. The name on the left",
		"is then filed under the one on the right, for every account (the demo is one).",
		"To keep the name on the left instead, turn the arrow round: <-",
	];
	let place: string | undefined;
	for (const { from, to } of pairs) {
		if (from.place !== place) {
			place = from.place;
			lines.push("", place);
		}
		lines.push(
			`[ ] ${describeUse(from)} -> ${describeUse(to)}`,
			`    ids: ${from.id} ${to.id}`,
		);
	}
	return `${lines.join("\n")}\n`;
}

/**
 * Reads the marked pairs back. Anything unclear throws, as guessing could merge
 * the wrong names.
 */
export function parseMergeList(text: string): {
	database: string;
	merges: ProductTypeMerge[];
} {
	const lines = text.split(/\r?\n/);
	const database = lines
		.find((line) => line.startsWith(DATABASE_LINE))
		?.slice(DATABASE_LINE.length)
		.trim();
	if (!database)
		throw new Error("The list doesn't say which database it is for.");

	const merges: ProductTypeMerge[] = [];
	lines.forEach((line, i) => {
		if (!line.includes("[") || UNMARKED.test(line)) return;
		const pair = line.match(MARKED);
		if (!pair)
			throw new Error(
				`Use [x] to merge a pair, or [ ] not to, and change only the arrow besides: ${line.trim()}`,
			);
		const ids = lines[i + 1]?.match(IDS);
		if (!ids) throw new Error(`The two ids are missing below: ${line.trim()}`);
		const [, leftName, arrow, rightName] = pair;
		const [, leftId, rightId] = ids;
		merges.push(
			arrow === "->"
				? {
						fromId: leftId,
						fromName: leftName,
						toId: rightId,
						toName: rightName,
					}
				: {
						fromId: rightId,
						fromName: rightName,
						toId: leftId,
						toName: leftName,
					},
		);
	});
	return { database, merges };
}
