import { describe, expect, it } from "vitest";
import { listedProductNamed } from "~/lib/product-list";
import type { Destination, Suggestion } from "~/lib/product-move-guess";
import {
	formatMoveList,
	type ListedMove,
	parseMoveList,
} from "~/lib/product-move-list";
import { subcategoryNamed } from "~/lib/receipt-taxonomy";

const DATABASE = "file:/somewhere/test.db";

function listed(name: string) {
	const product = listedProductNamed(name);
	if (!product) throw new Error(`${name} isn't on the list.`);
	return product;
}

function own(place: string, name: string): Destination {
	const found = subcategoryNamed(place);
	if (!found) throw new Error(`${place} isn't a subcategory.`);
	return { place: found, name };
}

function move(
	name: string,
	certainty: Suggestion["certainty"],
	to: Destination,
	overrides: Partial<ListedMove> = {},
): ListedMove {
	return {
		product: {
			id: `PRODUCE:fresh-fruit:${name.toLowerCase()}`,
			name,
			itemCount: 2,
			check: "abc",
		},
		place: "Fruit & Vegetables / Fresh Fruit",
		reviewCount: 0,
		printedNames: [],
		suggestion: { to, certainty, others: [] },
		...overrides,
	};
}

const BANANA = move("Banana", "sure", { product: listed("Bananas") });
const TOMATO = move(
	"Tomatoes",
	"unsure",
	{ product: listed("Canned tomatoes") },
	{
		reviewCount: 1,
		printedNames: ["TOMATE PELADO", "TOM  LATA"],
		suggestion: {
			to: { product: listed("Canned tomatoes") },
			certainty: "unsure",
			others: [listed("Tomatoes")],
		},
	},
);
const GARLIC = move(
	"Black garlic",
	"unlisted",
	own("Fresh Vegetables", "Black garlic"),
);
const FILE = formatMoveList(
	[GARLIC, TOMATO, BANANA],
	["a:b:c", "a:b:d", "a:b:e"],
	DATABASE,
);

/** The file with one piece of text changed, as a person would. */
function edited(from: string, to: string): string {
	expect(FILE).toContain(from);
	return FILE.replace(from, to);
}

describe("formatMoveList", () => {
	it("puts the sure ones first, then what to decide, then what isn't listed", () => {
		expect(FILE.slice(0, FILE.indexOf("Don't change"))).toBe(
			`Where each old product goes
Database: ${DATABASE}

Everything on the left is filed under the product on the right, for every account.
If one is wrong, change what's right of its arrow, to one of these:
  Bananas                          the name of a product on the list
  Fresh Vegetables / Black garlic  not on the list: a subcategory and a name
To leave an old product as it is, delete it from this file.

Sure: 1 product, 2 items. The list has this name, or this word for it.

1.   Banana (2 items) -> Bananas

To decide: 1 product, 2 items. The best guess is filled in.

2.   Tomatoes (2 items, 1 in To review) -> Canned tomatoes
      Now in Fruit & Vegetables / Fresh Fruit. Printed: TOMATE PELADO, TOM LATA. Or: Tomatoes.

Not on the list: 1 product, 2 items. Each stays, as a product of the accounts that have it.

3.   Black garlic (2 items) -> Fresh Vegetables / Black garlic

Also remove 3 old products that nothing uses. To keep them, delete this sentence.

`,
		);
	});
});

describe("parseMoveList", () => {
	it("reads its own file back", () => {
		expect(parseMoveList(FILE)).toEqual({
			database: DATABASE,
			moves: [BANANA, TOMATO, GARLIC].map(({ product, suggestion }) => ({
				product,
				to: suggestion.to,
			})),
			unusedIds: ["a:b:c", "a:b:d", "a:b:e"],
		});
	});

	it("reads one saved with Windows line endings", () => {
		expect(parseMoveList(FILE.replaceAll("\n", "\r\n"))).toEqual(
			parseMoveList(FILE),
		);
	});

	it("takes a correction, in any case, to a listed product or to one of its own", () => {
		expect(
			parseMoveList(edited("-> Canned tomatoes", "->  tomatoes ")).moves[1].to,
		).toEqual({ product: listed("Tomatoes") });
		expect(
			parseMoveList(
				edited("-> Canned tomatoes", "→ cans & jars / Sun paste, mild"),
			).moves[1].to,
		).toEqual(own("Cans & Jars", "Sun paste, mild"));
	});

	it("leaves out what was deleted", () => {
		const { moves, unusedIds } = parseMoveList(
			edited("1.   Banana (2 items) -> Bananas\n", "").replace(
				/Also remove.*\n/,
				"",
			),
		);
		expect(moves.map(({ product }) => product.name)).toEqual([
			"Tomatoes",
			"Black garlic",
		]);
		expect(unusedIds).toEqual([]);
	});

	it.each([
		["-> Bananas", "-> Bananna", "but Bananas is."],
		["-> Bananas", "-> Quokka", "Other Food / Quokka"],
		["-> Bananas", "->", "Write a product after the arrow"],
		["-> Bananas", "-> Fresh Fruit / Bananas", "Write only its name"],
		["-> Bananas", "-> World Foods / Kimchi x", "isn't a subcategory"],
		["-> Bananas", "-> Fresh Fruit / ", "Write a name after Fresh Fruit"],
		["1.   Banana (", "1.   Bananas (", "don't go together"],
		["1.   Banana (", "2.   Banana (", "don't go together"],
		["(2 items) -> Bananas", "Bananas", "Change only what's right"],
		["-> Canned tomatoes", "-> Fresh Fruit / Black garlic", "one place"],
	])("refuses %j changed to %j", (from, to, problem) => {
		expect(() => parseMoveList(edited(from, to))).toThrow(problem);
	});

	it("says everything that is wrong at once", () => {
		const text = edited("-> Bananas", "-> Quokka").replace(
			"-> Canned tomatoes",
			"-> Wombat",
		);
		expect(() => parseMoveList(text)).toThrow(/2 things.*Quokka.*Wombat/s);
	});

	it("refuses a number that is there twice", () => {
		const entry = "1.   Banana (2 items) -> Bananas";
		expect(() => parseMoveList(edited(entry, `${entry}\n${entry}`))).toThrow(
			"there twice",
		);
	});

	it("refuses a file that isn't whole", () => {
		expect(() => parseMoveList("Bananas")).toThrow("isn't a whole list");
		expect(() =>
			parseMoveList(FILE.slice(0, FILE.indexOf("Don't change"))),
		).toThrow("isn't a whole list");
		expect(() => parseMoveList(edited('1 {"id"', '1 "id"'))).toThrow(
			"bottom of the file was changed",
		);
	});
});
