/**
 * How large an amount or a quantity on a receipt can be. Far past any real
 * receipt, and well inside what can be stored: SQLite keeps larger integers
 * than JavaScript can read back, so one saved past `Number.MAX_SAFE_INTEGER`
 * makes every page that lists the receipt fail.
 */

/** €10 million, the first amount that is too much. */
export const TOO_MUCH_CENTS = 1_000_000_000;

/** Scales print three decimals, so nothing is bought in less than 0.001. */
const MIN_QUANTITY = 0.001;
/** The first quantity that is too much. */
const TOO_MANY = 1_000_000;
/** Stands for any quantity above 0 that is too little. */
const TOO_LITTLE = MIN_QUANTITY / 10;

export function isStorableCents(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		Math.abs(value) < TOO_MUCH_CENTS
	);
}

/** 0 is allowed: a receipt can print it, and `toNetLine` never divides by it. */
export function isStorableQuantity(value: unknown): value is number {
	return (
		typeof value === "number" &&
		(value === 0 || (value >= MIN_QUANTITY && value < TOO_MANY))
	);
}

/**
 * The quantity a field's text says, or `null` when it says none: blank, a lone
 * `.`, or a negative. One no receipt has stops just outside what can be
 * stored, so it stays on screen for `validateDraft` to refuse, and prices
 * worked out from it stay numbers.
 */
export function readQuantity(text: string): number | null {
	const parsed = Number.parseFloat(text);
	if (Number.isNaN(parsed) || parsed < 0) return null;
	return parsed === 0 ? 0 : Math.min(Math.max(parsed, TOO_LITTLE), TOO_MANY);
}

/** What `Intl` can format as a currency. It throws on anything else. */
export const CURRENCY_CODE = /^[A-Za-z]{3}$/;
