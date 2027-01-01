import { strToU8, zipSync } from "fflate";
import { type Cell, centsText, type Table } from "./table";

/**
 * An Excel file: a zip with a few XML files in it. Dates and prices are real
 * ones, so that Excel shows them the way the reader's country writes them.
 *
 * Texts are in a list of their own, and the cells only point to it. Writing
 * them in the cells is allowed too, but not every app shows those.
 */
export function toXlsx(tables: readonly Table[]): Uint8Array<ArrayBuffer> {
	const texts = new Map<string, number>();
	const sheets = tables.map((table) => sheetXml(table, texts));
	const files: Record<string, string> = {
		"[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SPREADSHEET}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${SPREADSHEET}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${SPREADSHEET}.sharedStrings+xml"/>${each(tables, (_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${SPREADSHEET}.worksheet+xml"/>`)}</Types>`,
		"_rels/.rels": `<Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml": `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${each(tables, ({ name }, n) => `<sheet name="${escaped(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets><definedNames>${each(tables, (table, n) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${n - 1}" hidden="1">'${escaped(table.name)}'!${rangeOf(table, "$")}</definedName>`)}</definedNames></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships xmlns="${RELATIONSHIPS}">${each(tables, (_, n) => `<Relationship Id="rId${n}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${tables.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/><Relationship Id="rId${tables.length + 2}" Type="${OFFICE}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
		"xl/styles.xml": STYLES,
		"xl/sharedStrings.xml": `<sst xmlns="${MAIN}" uniqueCount="${texts.size}">${[...texts.keys()].map((text) => `<si><t xml:space="preserve">${escaped(text)}</t></si>`).join("")}</sst>`,
	};
	for (const [index, sheet] of sheets.entries()) {
		files[`xl/worksheets/sheet${index + 1}.xml`] = sheet;
	}
	return zipSync(
		Object.fromEntries(
			Object.entries(files).map(([path, xml]) => [
				path,
				strToU8(
					`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`,
				),
			]),
		),
	);
}

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE =
	"http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const RELATIONSHIPS =
	"http://schemas.openxmlformats.org/package/2006/relationships";
const SPREADSHEET =
	"application/vnd.openxmlformats-officedocument.spreadsheetml";

/** The places in `cellXfs` below. */
const STYLE = { heading: 1, date: 2, money: 3 } as const;

/** 14 is the country's own short date, and 4 is 1,234.50 the way it writes that. */
const STYLES = `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** The names of the columns stay in view, with a filter in each. */
function sheetXml(table: Table, texts: Map<string, number>): string {
	const { columns, rows } = table;
	const textCell = (ref: string, text: string, style = ""): string => {
		const at = texts.get(text) ?? texts.size;
		texts.set(text, at);
		return `<c r="${ref}"${style} t="s"><v>${at}</v></c>`;
	};
	const cellXml = (cell: Cell, ref: string): string => {
		if (cell === null || cell === "") return "";
		if (typeof cell === "string") return textCell(ref, cell);
		if ("number" in cell) return `<c r="${ref}"><v>${cell.number}</v></c>`;
		return "cents" in cell
			? `<c r="${ref}" s="${STYLE.money}"><v>${centsText(cell.cents)}</v></c>`
			: `<c r="${ref}" s="${STYLE.date}"><v>${excelDay(cell.date)}</v></c>`;
	};
	const heading = each(columns, ({ name }, n) =>
		textCell(`${letter(n)}1`, name, ` s="${STYLE.heading}"`),
	);
	const body = each(
		rows,
		(cells, n) =>
			`<row r="${n + 1}">${each(cells, (cell, column) => cellXml(cell, `${letter(column)}${n + 1}`))}</row>`,
	);
	return `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${each(columns, ({ width }, n) => `<col min="${n}" max="${n}" width="${width}" customWidth="1"/>`)}</cols><sheetData><row r="1">${heading}</row>${body}</sheetData><autoFilter ref="${rangeOf(table)}"/></worksheet>`;
}

/** Counted from 1, as everything in the format is. */
const each = <T>(
	list: readonly T[],
	xml: (entry: T, n: number) => string,
): string => list.map((entry, index) => xml(entry, index + 1)).join("");

/** No table here is wider than the alphabet. */
const letter = (column: number): string => String.fromCharCode(64 + column);

const rangeOf = ({ columns, rows }: Table, fixed = ""): string =>
	`${fixed}A${fixed}1:${fixed}${letter(columns.length)}${fixed}${rows.length + 1}`;

/** Excel counts days from the end of 1899. */
const excelDay = (date: string): number =>
	Date.parse(date) / 86_400_000 + 25_569;

const ENTITIES: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
};

/** XML has no way to write most control characters. */
const escaped = (text: string): string =>
	text
		// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones to take out
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
		.replace(/[&<>"]/g, (character) => ENTITIES[character] ?? "");
