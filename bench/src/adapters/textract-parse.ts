/**
 * Textract's `AnalyzeExpense` returns every value as the text it read off the
 * page — `"12,34"`, `"25/01/2026"` — with no normalized numeric or date form
 * alongside it. Parsing that text is therefore part of this adapter's
 * *mapper*, which is the variable under test for a prompt-free doc parser,
 * so it lives in its own file with its own tests rather than inline.
 *
 * Two assumptions are made here, and both are recorded in bench/README.md
 * because they are choices, not facts:
 *
 * - **Ambiguous numeric dates are read day-first.** `03/04/2026` is 3 April,
 *   not 4 March. This is a locale assumption (European receipts), not a
 *   corpus-fitting one — the anti-leak rule forbids encoding *this corpus's*
 *   store quirks, and a date order is a property of where the receipt was
 *   printed. Where one component exceeds 12 the text disambiguates itself and
 *   the assumption never applies.
 * - **A 2-digit year is 20xx.** A grocery receipt from 1926 is not a case
 *   worth handling.
 *
 * Anything these rules cannot read returns `undefined`, never a guess — the
 * mapper then substitutes a sentinel that scores wrong, which is the honest
 * outcome for a value the tool did not deliver.
 */

/** Digits, separators and a sign; currency symbols, spaces and stray letters are dropped. */
function cleanNumeric(text: string): string {
	return text.replace(/[^\d,.-]/g, "").trim();
}

function isNegative(text: string): boolean {
	return /-/.test(text) || /\(\s*[\d.,]+\s*\)/.test(text);
}

/**
 * Money, where the last separator is the decimal point *unless* it is the
 * only one and is followed by exactly three digits — `1.234` is one thousand
 * two hundred and thirty-four, because no two-decimal currency writes a
 * three-digit fraction.
 */
export function parseAmountToCents(text: string): number | undefined {
	const cleaned = cleanNumeric(text);
	const digitsOnly = cleaned.replace(/[^\d]/g, "");
	if (digitsOnly.length === 0) return undefined;

	const separators = cleaned.match(/[,.]/g) ?? [];
	let whole = digitsOnly;
	let fraction = "";
	if (separators.length > 0) {
		const lastIndex = Math.max(
			cleaned.lastIndexOf(","),
			cleaned.lastIndexOf("."),
		);
		const after = cleaned.slice(lastIndex + 1).replace(/[^\d]/g, "");
		// Every group after a separator being exactly three digits is the
		// signature of thousands grouping (`1.234`, `1.234.567`); a two-digit
		// tail is a decimal fraction (`1.234,56`).
		const isThousands =
			after.length === 3 &&
			cleaned
				.split(/[,.]/)
				.slice(1)
				.every((group) => group.replace(/\D/g, "").length === 3);
		if (!isThousands && after.length > 0 && after.length <= 2) {
			whole = cleaned.slice(0, lastIndex).replace(/[^\d]/g, "");
			fraction = after;
		} else if (!isThousands && after.length > 2) {
			// More than two decimals is not money this bench knows how to read.
			return undefined;
		}
	}

	const cents =
		Number.parseInt(whole || "0", 10) * 100 +
		Number.parseInt(fraction.padEnd(2, "0") || "0", 10);
	if (!Number.isFinite(cents)) return undefined;
	return isNegative(text) ? -cents : cents;
}

/**
 * A quantity, where the last separator is always the decimal point: `0,652`
 * is 652 grams, and a grocery line never counts in thousands. This is the one
 * rule that genuinely differs from money's.
 */
export function parseQuantity(text: string): number | undefined {
	const cleaned = cleanNumeric(text);
	if (cleaned.replace(/[^\d]/g, "").length === 0) return undefined;
	const lastIndex = Math.max(
		cleaned.lastIndexOf(","),
		cleaned.lastIndexOf("."),
	);
	const normalized =
		lastIndex === -1
			? cleaned.replace(/[^\d-]/g, "")
			: `${cleaned.slice(0, lastIndex).replace(/[^\d-]/g, "")}.${cleaned.slice(lastIndex + 1).replace(/[^\d]/g, "")}`;
	const value = Number.parseFloat(normalized);
	return Number.isFinite(value) ? value : undefined;
}

const ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const NUMERIC = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/;

function isRealDate(year: number, month: number, day: number): boolean {
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
}

function format(year: number, month: number, day: number): string {
	return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Returns `YYYY-MM-DD`, or `undefined` when the text is not a date these rules read. */
export function parseReceiptDate(text: string): string | undefined {
	const trimmed = text
		.trim()
		.split(/\s+(?=\d{1,2}:\d{2})/)[0]
		.trim();

	const iso = ISO.exec(trimmed);
	if (iso) {
		const [year, month, day] = [+iso[1], +iso[2], +iso[3]];
		return isRealDate(year, month, day) ? format(year, month, day) : undefined;
	}

	const numeric = NUMERIC.exec(trimmed);
	if (!numeric) return undefined;
	const first = +numeric[1];
	const second = +numeric[2];
	const year = numeric[3].length === 2 ? 2000 + +numeric[3] : +numeric[3];
	// One component over 12 settles the order by itself; otherwise day-first.
	const [day, month] = second > 12 ? [second, first] : [first, second];
	return isRealDate(year, month, day) ? format(year, month, day) : undefined;
}
