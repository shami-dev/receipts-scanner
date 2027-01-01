import { formatAmount } from "~/lib/format";
import { dayMonth, yearOf } from "~/lib/insights/period";
import type { Article, Purchase } from "./types";

/** What a price is for, when it isn't for one pack. */
export type Per = "kg" | "l" | "dozen";

/** "a kilo", "/kg", "kilo" */
export const PER_TEXT: Record<
	Per,
	{ long: string; short: string; bare: string }
> = {
	kg: { long: "a kilo", short: "/kg", bare: "kilo" },
	l: { long: "a litre", short: "/l", bare: "litre" },
	dozen: { long: "a dozen", short: "/12", bare: "dozen" },
};

/** A price this old says nothing about today's. */
const OLD_DAYS = 365;
/** From here on one price is clearly lower than another. */
export const CLEARLY = 0.1;

export const latest = ({ purchases }: Article): Purchase =>
	purchases[purchases.length - 1];

export const isOld = (day: number, today: number): boolean =>
	today - day > OLD_DAYS;

const PER_UNIT = { g: "kg", ml: "l", piece: "dozen" } as const;

/** What its price can be given for, or null when the size isn't known. */
export const perOf = ({
	isLoose,
	size,
	unit,
}: Pick<Article, "isLoose" | "size" | "unit">): Per | null =>
	isLoose || size ? PER_UNIT[unit] : null;

/** Cents a kilo, litre or dozen. Not rounded, or close ones would be equal. */
export const rateOf = (
	{ isLoose, size, unit }: Pick<Article, "isLoose" | "size" | "unit">,
	cents: number,
): number =>
	isLoose ? cents : size ? (cents / size) * (unit === "piece" ? 12 : 1000) : 0;

export const cents = (amount: number): string =>
	formatAmount(Math.round(amount));

/** "15%" */
export const percent = (share: number): string =>
	`${Math.round(Math.abs(share) * 100)}%`;

/** "1.79–1.99", or one price when both read the same. */
export const between = (low: number, high: number): string =>
	cents(low) === cents(high) ? cents(low) : `${cents(low)}–${cents(high)}`;

/** Kept on one line: "400 ml", "28 Oct". */
export const unbroken = (text: string): string =>
	text.replaceAll(" ", "\u00a0");

/** In January, "28 Oct" can only be the last one. */
const PLAIN_DAYS = 300;

/** "28 Oct", and "28 Oct 2025" of one before that. */
export const dayText = (day: number, today: number): string =>
	today - day <= PLAIN_DAYS ? dayMonth(day) : `${dayMonth(day)} ${yearOf(day)}`;

/** "400 ml", "1.5 l", "0.5 kg" stays "500 g", "12 pieces". To be read back. */
export function sizeText(size: number, unit: Article["unit"]): string {
	if (unit === "piece") return `${size} ${size === 1 ? "piece" : "pieces"}`;
	return size < 1000
		? `${size} ${unit}`
		: `${Number((size / 1000).toFixed(3))} ${unit === "ml" ? "l" : "kg"}`;
}
