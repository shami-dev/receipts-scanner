import { MONTH_NAMES, monthOf, shortMonth } from "~/lib/insights/period";
import type { RowText } from "~/lib/prices/answer-words";
import type { Change, Comparison } from "~/lib/prices/compare";
import {
	cents,
	dayText,
	latest,
	PER_TEXT,
	percent,
	sizeText,
	unbroken,
} from "~/lib/prices/rates";
import type { Article, Thing } from "~/lib/prices/types";

/** What the Prices page says by itself, in words. */

/** From here on a price on a stall says which month it is from. */
const LATE_DAYS = 60;

export interface GoodText {
	name: string;
	price: string;
	unit: string;
	/** "−15%" */
	less: string;
	/** "Oct", when that was a while ago. */
	month: string;
	says: string;
}

const unitOf = ({ per }: Comparison): string =>
	per ? PER_TEXT[per].short : "";

/** One good on a stall. */
export function goodText(one: Comparison, today: number): GoodText {
	const { thing, per, stores, less } = one;
	const [best, next] = stores;
	const { day } = latest(best.article).receipt;
	const price = cents(best.rate);
	const name = per ? thing.name : nameOf(thing, best.article);
	return {
		name,
		price,
		unit: unitOf(one),
		less: `−${percent(less)}`,
		month: today - day > LATE_DAYS ? shortMonth(monthOf(day)) : "",
		says: `${name}, ${price}${per ? ` ${PER_TEXT[per].long}` : ""} at ${best.article.store} on ${dayText(day, today)}, ${percent(less)} less than at ${next.article.store}`,
	};
}

/** "Coconut milk, 1 l", when it comes in other sizes too. */
function nameOf({ name, articles }: Thing, { isLoose, size, unit }: Article) {
	const sizes = new Set(articles.flatMap((other) => other.size ?? []));
	return !isLoose && size !== null && sizes.size > 1
		? `${name}, ${unbroken(sizeText(size, unit))}`
		: name;
}

/** The printed name, for a pack whose product has several. */
function packName({ articles }: Thing, { isLoose, printed }: Article): string {
	const names = new Set(
		articles.filter((other) => !other.isLoose).map(({ plain }) => plain),
	);
	return !isLoose && names.size > 1 ? `${printed}, ` : "";
}

/** A row of the list of comparisons. An even one names both stores. */
export function comparedRow(one: Comparison, isEven: boolean): RowText {
	const { thing, per, stores } = one;
	const [best, next] = stores;
	const other = `${cents(next.rate)} at ${next.article.store}`;
	return {
		name: per ? thing.name : nameOf(thing, best.article),
		detail: `${per ? "" : packName(thing, best.article)}${isEven ? `at ${best.article.store}, ` : ""}${other}`,
		price: cents(best.rate),
		unit: unitOf(one),
	};
}

export interface ChangeText {
	name: string;
	store: string;
	/** "+23%" */
	by: string;
	was: string;
	now: string;
	unit: string;
	says: string;
}

export function changeText({
	thing,
	article,
	from,
	to,
	by,
	since,
}: Change): ChangeText {
	const per = article.isLoose ? (article.unit === "ml" ? "l" : "kg") : null;
	const name = nameOf(thing, article);
	const { store } = article;
	return {
		name,
		store,
		by: `${by > 0 ? "+" : "−"}${percent(by)}`,
		was: cents(from),
		now: cents(to),
		unit: per ? PER_TEXT[per].short : "",
		says: `${name}, ${store}, ${percent(by)} ${by > 0 ? "more" : "less"}, from ${cents(from)} to ${cents(to)}${per ? ` ${PER_TEXT[per].long}` : ""}, since ${MONTH_NAMES[monthOf(since)]}`,
	};
}

/** "3 prices up, 5 down", "1 price down". */
export function changesTitle(up: number, down: number): string {
	const prices = (count: number) => (count === 1 ? "price" : "prices");
	if (up === 0) return `${down} ${prices(down)} down`;
	return `${up} ${prices(up)} up${down > 0 ? `, ${down} down` : ""}`;
}
