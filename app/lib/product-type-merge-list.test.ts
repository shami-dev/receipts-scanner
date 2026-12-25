import { describe, expect, it } from "vitest";
import {
	formatMergeList,
	type ProductTypeUse,
	parseMergeList,
} from "~/lib/product-type-merge-list";

const use = (name: string, overrides: Partial<ProductTypeUse> = {}) => ({
	id: `PRODUCE:fresh-fruit:${name.toLowerCase()}`,
	name,
	place: "Fruit & Vegetables / Fresh Fruit",
	itemCount: 1,
	accountCount: 1,
	...overrides,
});

const list = formatMergeList(
	[
		{
			from: use("Banana", { itemCount: 3 }),
			to: use("Bananas", { itemCount: 12, accountCount: 2 }),
		},
		{ from: use("Fig"), to: use("Figs") },
	],
	"file:made-up.db",
);

describe("the merge list", () => {
	it("shows each pair with its use, nothing marked", () => {
		expect(list).toContain(
			[
				"Fruit & Vegetables / Fresh Fruit",
				"[ ] Banana (3 items, 1 account) -> Bananas (12 items, 2 accounts)",
				"    ids: PRODUCE:fresh-fruit:banana PRODUCE:fresh-fruit:bananas",
				"[ ] Fig (1 item, 1 account) -> Figs (1 item, 1 account)",
			].join("\n"),
		);
		expect(parseMergeList(list)).toEqual({
			database: "file:made-up.db",
			merges: [],
		});
	});

	const FIG = { id: "PRODUCE:fresh-fruit:fig", name: "Fig" };
	const FIGS = { id: "PRODUCE:fresh-fruit:figs", name: "Figs" };
	const merging = (from: typeof FIG, to: typeof FIG) => [
		{ fromId: from.id, fromName: from.name, toId: to.id, toName: to.name },
	];

	it("reads back only the marked pairs, whatever the editor did", () => {
		const marked = list.replace("[ ] Fig", "[X ] Fig").replace(/\n/g, "\r\n");
		expect(parseMergeList(marked).merges).toEqual(merging(FIG, FIGS));
	});

	it("keeps the name on the left when the arrow is turned round", () => {
		const turned = list
			.replace("[ ] Fig", "[x] Fig")
			.replace("-> Figs", "<- Figs");
		expect(parseMergeList(turned).merges).toEqual(merging(FIGS, FIG));
	});

	it("refuses what it can't be sure of", () => {
		const refused = (edited: string, message: string) =>
			expect(() => parseMergeList(edited)).toThrow(message);
		for (const mark of ["[y]", "[x", "- [x]"])
			refused(list.replace("[ ]", mark), `${mark} Banana`);
		refused(list.replace("[ ] Fig (1 item", "[x] Fig (one item"), "[x] Fig");
		refused(
			list
				.replace("[ ] Fig", "[x] Fig")
				.replace("ids: PRODUCE:fresh-fruit:fig ", ""),
			"ids are missing below: [x] Fig",
		);
		refused(list.replace("Database: ", ""), "database");
	});

	it("can't be marked by a product type's own name", () => {
		const sneaky = formatMergeList(
			[
				{
					from: use("Fig\n[x] Fig\n a -> b", { id: "made-up:fig" }),
					to: use("Figs"),
				},
			],
			"file:made-up.db",
		);
		expect(parseMergeList(sneaky).merges).toEqual([]);
	});
});
