/**
 * The file `npm run db:move-to-product-list` writes: every product saved before
 * there was a product list, and where it goes. Plain text, as a person checks
 * it and corrects it by hand.
 *
 * What is right of an arrow decides a move. The part at the bottom says what
 * each number stands for, and what was saved when the file was made
 * (`product-move.server.ts` compares that before it changes anything).
 */

import { z } from "zod";
import { describeCount } from "~/lib/format";
import { LISTED_PRODUCTS, listedProductNamed } from "~/lib/product-list";
import {
	type Destination,
	isOpenSubcategory,
	type Suggestion,
} from "~/lib/product-move-guess";
import { closeProductType, tidyProductType } from "~/lib/product-type-match";
import {
	ALL_SUBCATEGORIES,
	CATEGORY_DISPLAY_NAMES,
	type Subcategory,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";

/** One old product, as the file names it. */
const oldProductSchema = z.object({
	/** Its `product_types` id, or the one it would have if it only waits in To review. */
	id: z.string().min(1),
	name: z.string().min(1),
	/** Set when it was saved without a name: the printed name it goes by instead. */
	printed: z.string().optional(),
	itemCount: z.number().int(),
	/** Stands for who has how many of it, printed how (`product-move.server.ts`). */
	check: z.string().min(1),
});

export type OldProductRef = z.infer<typeof oldProductSchema>;

/** An old product to decide about, with the suggestion. */
export interface ListedMove {
	product: OldProductRef;
	/** "Pantry / World Foods" */
	place: string;
	reviewCount: number;
	printedNames: readonly string[];
	suggestion: Suggestion;
}

/** What a checked file asks for. */
export interface MoveFile {
	database: string;
	moves: { product: OldProductRef; to: Destination }[];
	/** Old products to remove: the ones nothing used when the file was made. */
	unusedIds: string[];
}

const DATABASE_LINE = "Database: ";
const BOTTOM = "Don't change anything below.";
const REMOVE_UNUSED = /^Also remove \d+ old products?\b/;

const NUMBERED = /^\s*(\d+)\.\s/;
const MOVE =
	/^\s*\d+\.\s+(.+) \(\d+ items?(?:, \d+ in To review)?\)\s*(?:->|→)(.*)$/;
const BOTTOM_LINE = /^(\d+) (\{.*\})$/;
const BOTTOM_UNUSED = /^unused (\[.*\])$/;

const MAX_PRINTED_NAMES = 3;
/** Longer names than this push their own arrow out, not everyone's. */
const MAX_ALIGNED = 56;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function describePlace({ category, name }: Subcategory): string {
	return `${CATEGORY_DISPLAY_NAMES[category]} / ${name}`;
}

/** A destination the way the file writes it, and reads it. */
export const formatDestination = (to: Destination): string =>
	"product" in to ? to.product.name : `${to.place.name} / ${oneLine(to.name)}`;

const describeUse = ({ product, reviewCount }: ListedMove): string =>
	[
		describeCount(product.itemCount, "item"),
		...(reviewCount > 0 ? [`${reviewCount} in To review`] : []),
	].join(", ");

/** What helps to decide: where it is, what receipts call it, what else it could be. */
function describeEvidence({
	place,
	printedNames,
	suggestion,
}: ListedMove): string {
	const printed = printedNames.slice(0, MAX_PRINTED_NAMES).map(oneLine);
	return [
		`      Now in ${place}.`,
		...(printed.length > 0 ? [`Printed: ${printed.join(", ")}.`] : []),
		...(suggestion.others.length > 0
			? [`Or: ${suggestion.others.map(({ name }) => name).join(", ")}.`]
			: []),
	].join(" ");
}

/** Writes the file: the sure ones, the ones to decide, the ones not on the list. */
export function formatMoveList(
	moves: ListedMove[],
	unusedIds: string[],
	database: string,
): string {
	const lines = [
		"Where each old product goes",
		`${DATABASE_LINE}${database}`,
		"",
		"Everything on the left is filed under the product on the right, for every account.",
		"If one is wrong, change what's right of its arrow, to one of these:",
		"  Bananas                          the name of a product on the list",
		"  Fresh Vegetables / Black garlic  not on the list: a subcategory and a name",
		"To leave an old product as it is, delete it from this file.",
	];
	const bottom: string[] = [];
	const addGroup = (
		certainty: Suggestion["certainty"],
		title: string,
		note: string,
	) => {
		const group = moves.filter(
			(move) => move.suggestion.certainty === certainty,
		);
		if (group.length === 0) return;
		const items = group.reduce((sum, move) => sum + move.product.itemCount, 0);
		lines.push(
			"",
			`${title}: ${describeCount(group.length, "product")}, ${describeCount(items, "item")}. ${note}`,
			"",
		);
		const rows = group.map((move) => {
			bottom.push(`${bottom.length + 1} ${JSON.stringify(move.product)}`);
			return {
				move,
				left: `${`${bottom.length}.`.padEnd(5)}${oneLine(move.product.name)} (${describeUse(move)})`,
			};
		});
		const width = Math.min(
			MAX_ALIGNED,
			Math.max(...rows.map(({ left }) => left.length)),
		);
		for (const { move, left } of rows) {
			lines.push(
				`${left.padEnd(width)} -> ${formatDestination(move.suggestion.to)}`,
			);
			if (certainty === "unsure") lines.push(describeEvidence(move));
		}
	};
	addGroup("sure", "Sure", "The list has this name, or this word for it.");
	addGroup("unsure", "To decide", "The best guess is filled in.");
	addGroup(
		"unlisted",
		"Not on the list",
		"Each stays, as a product of the accounts that have it.",
	);
	if (unusedIds.length > 0) {
		bottom.push(`unused ${JSON.stringify(unusedIds)}`);
		lines.push(
			"",
			`Also remove ${describeCount(unusedIds.length, "old product")} that nothing uses. To keep them, delete this sentence.`,
		);
	}
	return `${[...lines, "", BOTTOM, ...bottom].join("\n")}\n`;
}

/** Reads what is right of an arrow, or says what is wrong with it. */
function readDestination(text: string): Destination | { problem: string } {
	const typed = tidyProductType(text);
	if (typed === "") {
		return {
			problem: "Write a product after the arrow, or delete all of it.",
		};
	}
	const product = listedProductNamed(typed);
	if (product) return { product };

	const slash = typed.indexOf("/");
	if (slash === -1) {
		const near = closeProductType(
			typed,
			LISTED_PRODUCTS.map(({ name }) => name),
		);
		return {
			problem: `${typed} isn't on the product list${near ? `, but ${near} is` : ""}. To make it a product of its own, write a subcategory first: Other Food / ${typed}.`,
		};
	}
	const place = typed.slice(0, slash);
	const name = tidyProductType(typed.slice(slash + 1));
	const found = ALL_SUBCATEGORIES.find(
		(subcategory) =>
			isOpenSubcategory(subcategory.id) &&
			subcategoryKey(subcategory.name) === subcategoryKey(place),
	);
	if (!found) {
		return { problem: `${place.trim()} isn't a subcategory you can use.` };
	}
	if (subcategoryKey(name) === "") {
		return { problem: `Write a name after ${found.name} /.` };
	}
	const listed = listedProductNamed(name);
	return listed
		? { problem: `${listed.name} is on the product list. Write only its name.` }
		: { name, place: found };
}

/** What each number stands for, and what nothing used, from the bottom of the file. */
function readBottom(lines: string[]) {
	const products = new Map<number, OldProductRef>();
	const unusedIds: string[] = [];
	for (const line of lines) {
		if (line.trim() === "") continue;
		const [, unused] = line.trim().match(BOTTOM_UNUSED) ?? [];
		if (unused) {
			unusedIds.push(...z.array(z.string()).parse(JSON.parse(unused)));
			continue;
		}
		const [, number, json] = line.trim().match(BOTTOM_LINE) ?? [];
		if (!json)
			throw new Error("The bottom of the file was changed. Make a new one.");
		products.set(Number(number), oldProductSchema.parse(JSON.parse(json)));
	}
	return { products, unusedIds };
}

/**
 * Reads a checked file back. Anything unclear is refused, all of it at once, as
 * guessing could move the wrong items.
 */
export function parseMoveList(text: string): MoveFile {
	const lines = text.split(/\r?\n/);
	const bottomAt = lines.indexOf(BOTTOM);
	const database = lines
		.find((line) => line.startsWith(DATABASE_LINE))
		?.slice(DATABASE_LINE.length)
		.trim();
	if (!database || bottomAt === -1) {
		throw new Error(
			"That isn't a whole list from this command. Make a new one.",
		);
	}
	const { products, unusedIds } = readBottom(lines.slice(bottomAt + 1));

	const problems: string[] = [];
	const moves = new Map<number, MoveFile["moves"][number]>();
	/** Where the accounts' own products go, by the key of their name. */
	const places = new Map<string, string>();
	let removeUnused = false;
	for (const line of lines.slice(0, bottomAt)) {
		if (REMOVE_UNUSED.test(line)) removeUnused = true;
		const number = Number(line.match(NUMBERED)?.[1]);
		if (Number.isNaN(number)) continue;
		const [, name, right] = line.match(MOVE) ?? [];
		const product = products.get(number);
		if (name === undefined || right === undefined) {
			problems.push(`${line.trim()}\n  Change only what's right of the arrow.`);
			continue;
		}
		if (!product || oneLine(product.name) !== name.trim()) {
			problems.push(
				`${line.trim()}\n  The number and the name don't go together. Change only what's right of the arrow.`,
			);
			continue;
		}
		if (moves.has(number)) {
			problems.push(`${line.trim()}\n  This number is there twice.`);
			continue;
		}
		const to = readDestination(right);
		if ("problem" in to) {
			problems.push(`${line.trim()}\n  ${to.problem}`);
			continue;
		}
		if ("name" in to) {
			// An account has one product of a name, in one place.
			const key = subcategoryKey(to.name);
			const place = places.get(key) ?? to.place.name;
			places.set(key, place);
			if (place !== to.place.name) {
				problems.push(
					`${line.trim()}\n  ${to.name} is in ${place} further up. One name has one place.`,
				);
				continue;
			}
		}
		moves.set(number, { product, to });
	}
	if (problems.length > 0) {
		throw new Error(
			`${describeCount(problems.length, "thing")} to put right in the file first. Nothing was changed.\n\n${problems.join("\n")}`,
		);
	}
	return {
		database,
		moves: [...moves.values()],
		unusedIds: removeUnused ? unusedIds : [],
	};
}
