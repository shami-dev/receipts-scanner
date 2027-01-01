import { type Cell, centsText, type Table } from "./table";

/**
 * A table as CSV (RFC 4180): commas, a point in numbers, dates as 2026-12-28.
 * The mark at the start tells Excel that it is UTF-8, or "Pão" comes out wrong.
 */
export function toCsv({ columns, rows }: Table): string {
	const lines = [columns.map(({ name }) => name), ...rows].map((cells) =>
		cells.map(cellText).join(","),
	);
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function cellText(cell: Cell): string {
	if (cell === null) return "";
	if (typeof cell === "string") return quoted(asPlainText(cell));
	if ("cents" in cell) return centsText(cell.cents);
	if ("number" in cell) return String(cell.number);
	return cell.date;
}

const quoted = (text: string): string =>
	/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

/**
 * A spreadsheet runs text that starts like a formula, and what is printed on a
 * receipt is written by others. An apostrophe in front makes it text.
 */
const asPlainText = (text: string): string =>
	/^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
