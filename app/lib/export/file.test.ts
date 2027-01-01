import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { type FileKind, makeExportFile } from "./file";
import { item, receipt } from "./fixtures";
import type { ExportReceipt } from "./types";

const ALL = { from: "2026-11", to: "2026-12" };

const text = (receipts: ExportReceipt[], kind: FileKind, span = ALL) =>
	makeExportFile(receipts, span, kind).text();

/** Without the mark at the start and the names of the columns. */
const csvRows = async (...receipts: ExportReceipt[]) =>
	(await text(receipts, "csv")).split("\r\n").slice(1, -1);

const salt = item("Salt", 105, {
	printed: "SALT 1KG",
	packs: 2,
	amount: { unit: "g", value: 2000 },
	fullCents: 130,
});

describe("the CSV file", () => {
	it("has a row per item, under names a spreadsheet can use", async () => {
		const csv = await text([receipt("2026-12-28", [salt])], "csv");
		expect(csv).toBe(
			`${[
				"Receipt,Date,Store,Item,Printed as,Category,Subcategory,Packs,Total size,Size unit,Price before discount,Price paid,Currency",
				"1,2026-12-28,Pennywren,Salt,SALT 1KG,Pantry,Spices,2,2000,g,1.30,1.05,EUR",
			].join("\r\n")}\r\n`,
		);
	});

	it("starts with the mark that tells Excel it is UTF-8", async () => {
		const file = makeExportFile([], ALL, "csv");
		const bytes = new Uint8Array(await file.arrayBuffer());
		expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});

	it("keeps commas, quotes and line breaks inside their cell", async () => {
		const [row] = await csvRows(
			receipt("2026-12-28", [item("Salt", 1, { printed: 'SALT, 12" \n X' })]),
		);
		expect(row).toContain(',"SALT, 12"" \n X",');
	});

	it("runs no text as a formula, and leaves amounts alone", async () => {
		const [row] = await csvRows(
			receipt("2026-12-28", [item("Salt", -250, { printed: "=1+1" })]),
		);
		expect(row).toContain(",'=1+1,");
		expect(row).toContain(",-2.50,EUR");
	});

	it.each([
		["Bottle deposits", { depositCents: 20, paidCents: 120 }, "0.20,0.20"],
		["Discounts", { paidCents: 70 }, "0.00,-0.30"],
		["Not itemised", { paidCents: 105 }, "0.05,0.05"],
	])("has a row for %s, so that it adds up to what was paid", async (name, money, amounts) => {
		const rows = await csvRows(
			receipt("2026-12-28", [item("Salt", 100)], money),
		);
		expect(rows).toHaveLength(2);
		expect(rows[1]).toBe(
			`1,2026-12-28,Pennywren,${name},,${name},,,,,${amounts},EUR`,
		);
	});
});

describe("every file", () => {
	const receipts = [
		receipt("2026-10-31", [item("October", 1)]),
		receipt("2026-11-01", [item("November", 1)]),
		receipt("2026-12-31", [item("December", 1)]),
	];

	it("has only the chosen months, first and last day included", async () => {
		const names = JSON.parse(await text(receipts, "json")).map(
			({ items }: { items: { name: string }[] }) => items[0].name,
		);
		expect(names).toEqual(["November", "December"]);
	});

	it("is named after them", () => {
		expect(makeExportFile(receipts, ALL, "xlsx").name).toBe(
			"receipts-2026-11-to-2026-12.xlsx",
		);
		const month = { from: "2026-12", to: "2026-12" };
		expect(makeExportFile(receipts, month, "csv").name).toBe(
			"receipts-2026-12.csv",
		);
	});
});

it("writes JSON with an entry per receipt", async () => {
	const [entry] = JSON.parse(
		await text(
			[receipt("2026-12-28", [salt], { depositCents: 25, paidCents: 130 })],
			"json",
		),
	);
	expect(entry).toEqual({
		date: "2026-12-28",
		store: "Pennywren",
		address: null,
		currency: "EUR",
		totalPaid: 1.3,
		bottleDeposits: 0.25,
		items: [
			{
				name: "Salt",
				printedAs: "SALT 1KG",
				category: "Pantry",
				subcategory: "Spices",
				packs: 2,
				totalSize: { value: 2000, unit: "g" },
				priceBeforeDiscount: 1.3,
				pricePaid: 1.05,
			},
		],
	});
});

describe("the Excel file", () => {
	const open = async (...receipts: ExportReceipt[]) => {
		const file = makeExportFile(receipts, ALL, "xlsx");
		const parts = unzipSync(new Uint8Array(await file.arrayBuffer()));
		return (path: string) => strFromU8(parts[path]);
	};

	it("has real dates and numbers, and texts by their place in the list", async () => {
		const read = await open(receipt("2026-12-28", [salt]));
		const sheet = read("xl/worksheets/sheet1.xml");
		// 28 December 2026 is Excel's day 46384.
		expect(sheet).toContain('<c r="B2" s="2"><v>46384</v></c>');
		expect(sheet).toContain('<c r="L2" s="3"><v>1.05</v></c>');
		const at = Number(/<c r="E2" t="s"><v>(\d+)</.exec(sheet)?.[1]);
		const texts = [
			...read("xl/sharedStrings.xml").matchAll(/<si><t[^>]*>([^<]*)</g),
		].map(([, each]) => each);
		expect(texts[at]).toBe("SALT 1KG");
		expect(new Set(texts).size).toBe(texts.length);
	});

	it("has a second sheet with a row per receipt", async () => {
		const read = await open(
			receipt("2026-11-01", [salt]),
			receipt("2026-12-28", [salt, salt]),
		);
		expect(read("xl/workbook.xml")).toContain('<sheet name="Receipts"');
		const sheet = read("xl/worksheets/sheet2.xml");
		expect(sheet).toContain('<c r="E3"><v>2</v></c>');
		expect(sheet).toContain('<c r="G3" s="3"><v>2.10</v></c>');
	});

	it("leaves out what XML can't hold", async () => {
		const read = await open(
			receipt("2026-12-28", [
				item("Salt", 1, { printed: "A&B <C>\u0000\u001B \uD83E" }),
			]),
		);
		expect(read("xl/sharedStrings.xml")).toContain(
			">A&amp;B &lt;C&gt; \uFFFD<",
		);
	});
});
