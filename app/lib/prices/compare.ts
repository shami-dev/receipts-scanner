import { groupBy } from "~/lib/insights/amounts";
import {
	CLEARLY,
	isOld,
	latest,
	type Per,
	perOf,
	rateOf,
} from "~/lib/prices/rates";
import type { Article, PriceBook, Thing } from "~/lib/prices/types";

/**
 * What the Prices page says by itself: where something costs less, and what
 * costs more or less than before. No markup in here.
 *
 * Stores are compared only for the same thing: fresh food of one kind by the
 * kilo, eggs by the dozen, and packs with the same printed name and size. Each
 * store stands for its latest price, up to a year old.
 */

export interface Comparison {
	thing: Thing;
	/** What the prices are for, or null for a pack. */
	per: Per | null;
	/** One a store, cheapest first. At least two. */
	stores: { article: Article; rate: number }[];
	/** How much less the cheapest is than the next, 0–1. */
	less: number;
}

export interface Change {
	thing: Thing;
	article: Article;
	from: number;
	to: number;
	/** -0.2 is a fifth cheaper. */
	by: number;
	/** The day of the price it changed from. */
	since: number;
}

/** A change smaller than this is rounding. */
const LEAST_CHANGE = 0.03;

const isFair = (article: Article, today: number): boolean =>
	!article.isUnweighed &&
	!article.isMixedUp &&
	!isOld(latest(article).receipt.day, today);

/** What tells two different things of one product apart. */
function shelfOf(thing: Thing, article: Article): string | null {
	const per = perOf(article);
	if (per === null) return null;
	if (thing.isAlike || (thing.isKind && article.isLoose)) return per;
	return article.isLoose
		? `${per}|${article.plain}`
		: `${article.plain}|${article.size}${article.unit}`;
}

/** Everything bought in two stores or more, the biggest difference first. */
export function compareStores({ things, today }: PriceBook): Comparison[] {
	return things
		.flatMap((thing) => {
			const fair = thing.articles.filter((article) => isFair(article, today));
			const shelves = groupBy(fair, (article) => shelfOf(thing, article));
			return [...shelves].flatMap(([shelf, own]) =>
				shelf === null ? [] : (comparisonOf(thing, own) ?? []),
			);
		})
		.sort((a, b) => b.less - a.less);
}

function comparisonOf(
	thing: Thing,
	articles: readonly Article[],
): Comparison | null {
	const per = thing.isAlike || articles[0].isLoose ? perOf(articles[0]) : null;
	const priced = articles.map((article) => {
		const { full } = latest(article);
		return { article, rate: per ? rateOf(article, full) : full };
	});
	const stores = [...groupBy(priced, ({ article }) => article.store).values()]
		.map((own) =>
			own.reduce((a, b) => {
				const later =
					latest(b.article).receipt.day - latest(a.article).receipt.day;
				return later > 0 || (later === 0 && b.rate < a.rate) ? b : a;
			}),
		)
		.sort((a, b) => a.rate - b.rate);
	if (stores.length < 2) return null;
	return { thing, per, stores, less: 1 - stores[0].rate / stores[1].rate };
}

export const isClear = ({ less }: Comparison): boolean => less >= CLEARLY;

/** The same thing in the same store, now and at the start of the last year. */
export function findChanges({ things, today }: PriceBook): Change[] {
	return things
		.flatMap((thing) =>
			thing.articles.flatMap((article): Change[] => {
				if (!isFair(article, today)) return [];
				const [first] = article.purchases.filter(
					({ receipt: { day } }) => !isOld(day, today),
				);
				const to = latest(article).full;
				const by = to / first.full - 1;
				return Math.abs(by) < LEAST_CHANGE
					? []
					: [
							{
								thing,
								article,
								from: first.full,
								to,
								by,
								since: first.receipt.day,
							},
						];
			}),
		)
		.sort((a, b) => b.by - a.by);
}

/** One store's stall: what it is clearly the cheapest for. */
export interface Stall {
	store: string;
	goods: Comparison[];
}

/** The most goods a stall has room for in front. */
export const MAX_GOODS = 3;

/** The fullest stalls first, then the store most is spent in. */
export function stallsOf(
	{ stores }: PriceBook,
	comparisons: readonly Comparison[],
): Stall[] {
	const rank = (store: string) =>
		stores.findIndex(({ name }) => name === store);
	const inFront = ({ goods }: Stall) => Math.min(goods.length, MAX_GOODS);
	return [
		...groupBy(
			comparisons.filter(isClear),
			({ stores: [best] }) => best.article.store,
		),
	]
		.map(([store, goods]) => ({ store, goods }))
		.sort((a, b) => inFront(b) - inFront(a) || rank(a.store) - rank(b.store));
}
