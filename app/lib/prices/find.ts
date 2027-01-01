import { isMisspelling } from "~/lib/product-type-match";
import { findsWord, nameWords, wordsOf } from "~/lib/search-words";
import { isOld, latest } from "./rates";
import type { Article, PriceBook, PriceStore, Thing } from "./types";

/**
 * Finding a product by its name, category, store, or what a receipt printed.
 * A brand is found where the receipt prints it, and nowhere else.
 */

export interface Hit {
	thing: Thing;
	/** The ones that fit: all of them, or those with the brand or store typed. */
	articles: Article[];
}

export interface Findings {
	hits: Hit[];
	/** What the first one is called is exactly what was typed. */
	isExact: boolean;
	/** Stores with the typed name. */
	stores: PriceStore[];
	/** Words that no receipt has, when the others found something. */
	unprinted: string;
	/** Names close to a misspelt one, when nothing was found. */
	near: Thing[];
}

interface Indexed {
	thing: Thing;
	name: string[];
	words: string[];
	articles: { article: Article; words: string[] }[];
	/** How many times it was bought. */
	count: number;
}

const MAX_NEAR = 4;
/** A store gone to less than this share of the time is a rare one. */
const RARE = 0.04;
const MAX_IDEAS = 8;
/** With fewer there is not much rare about them. */
const MIN_RARE = 4;

const countOf = (articles: readonly Article[]): number =>
	articles.reduce((all, { purchases }) => all + purchases.length, 0);

export interface Ideas {
	title: string;
	things: Thing[];
}

export interface Finder {
	find: (query: string) => Findings;
	/** What to offer before anything is typed. */
	ideas: Ideas;
}

/** Reads the whole book once, so that every key pressed is quick. */
export function finderFor(book: PriceBook): Finder {
	const index = book.things.map(
		(thing): Indexed => ({
			thing,
			name: nameWords(thing.name),
			words: nameWords(thing.words),
			articles: thing.articles.map((article) => ({
				article,
				words: [...nameWords(article.printed), ...nameWords(article.store)],
			})),
			count: countOf(thing.articles),
		}),
	);
	return {
		find: (query) => findIn(index, book.stores, query),
		ideas: ideasIn(book),
	};
}

const hasAll = (typed: readonly string[], words: readonly string[]): boolean =>
	typed.every((word) => words.some((own) => findsWord(word, own)));

function findIn(
	index: readonly Indexed[],
	stores: readonly PriceStore[],
	query: string,
): Findings {
	const typed = wordsOf(query);
	const found = hitsFor(index, typed);
	const nothing = { isExact: false, stores: [], unprinted: "", near: [] };
	if (found.length > 0) {
		return {
			...nothing,
			hits: found,
			isExact: wordsOf(found[0].thing.name).join(" ") === typed.join(" "),
			stores: stores.filter(({ name }) => hasAll(typed, nameWords(name))),
		};
	}
	const near = nearIn(index, typed);
	if (near.length > 0) return { ...nothing, hits: [], near };
	const part = printedPart(index, query);
	return part
		? { ...nothing, hits: hitsFor(index, part.kept), unprinted: part.left }
		: { ...nothing, hits: [] };
}

/** The product's own name first, then the one bought most. */
function hitsFor(index: readonly Indexed[], typed: readonly string[]): Hit[] {
	if (typed.length === 0) return [];
	const text = typed.join(" ");
	return index
		.flatMap(({ thing, name, words, articles, count }) => {
			if (hasAll(typed, name)) {
				const own = wordsOf(thing.name).join(" ");
				const score = own === text ? 0 : own.startsWith(text) ? 1 : 2;
				return [{ thing, articles: thing.articles, count, score }];
			}
			const fitting = articles
				.filter((own) => hasAll(typed, [...name, ...own.words]))
				.map(({ article }) => article);
			if (fitting.length > 0) {
				const score = 3;
				return [{ thing, articles: fitting, count: countOf(fitting), score }];
			}
			return hasAll(typed, [...name, ...words])
				? [{ thing, articles: thing.articles, count, score: 4 }]
				: [];
		})
		.sort((a, b) => a.score - b.score || b.count - a.count)
		.map(({ thing, articles }) => ({ thing, articles }));
}

/** Typed in a hurry: every word but the misspelt one has to be right. */
function nearIn(index: readonly Indexed[], typed: readonly string[]): Thing[] {
	const isNear = ({ name }: Indexed) =>
		typed.every((word) =>
			name.some((own) => findsWord(word, own) || isMisspelling(word, own)),
		);
	return index
		.filter(isNear)
		.sort((a, b) => b.count - a.count)
		.slice(0, MAX_NEAR)
		.map(({ thing }) => thing);
}

const SIZE = /^\d+(?:[.,]\d+)?(?:ml|cl|l|g|kg)?$|^(?:ml|cl|l|g|kg)$/i;

/**
 * "aroy-d coconut milk", when no receipt prints the brand: the words that do
 * name a product, and the ones left out. Null when none does.
 */
function printedPart(
	index: readonly Indexed[],
	query: string,
): { kept: string[]; left: string } | null {
	const parts = query
		.trim()
		.split(/\s+/)
		.map((text) => ({ text, words: wordsOf(text) }))
		.filter(({ text, words }) => words.length > 0 && !SIZE.test(text));
	let best: typeof parts = [];
	let bestScore = 0;
	for (const { name } of index) {
		const kept = parts.filter(
			({ words }) => words.join("").length > 2 && hasAll(words, name),
		);
		const words = kept.flatMap((part) => part.words);
		// Half a point for a name that is named in full.
		const isWhole = name.every((own) => words.some((w) => findsWord(w, own)));
		const score = kept.length && kept.length + (isWhole ? 0.5 : 0);
		if (score > bestScore) [best, bestScore] = [kept, score];
	}
	if (best.length === 0) return null;
	return {
		kept: best.flatMap(({ words }) => words),
		left: parts
			.filter((part) => !best.includes(part))
			.map(({ text }) => text)
			.join(" "),
	};
}

/**
 * What only comes from stores gone to now and then, so that it is hard to find
 * anywhere else. Without enough of it, what is bought most.
 */
function ideasIn({ things, stores, today }: PriceBook): Ideas {
	const trips = stores.reduce((all, store) => all + store.trips, 0);
	const rareStores = new Set(
		stores
			.filter((store) => store.trips <= Math.max(1, trips * RARE))
			.map(({ name }) => name),
	);
	const byCount = things
		.filter(({ group }) => group !== "household")
		.map((thing) => ({ thing, count: countOf(thing.articles) }))
		.sort((a, b) => b.count - a.count || lastDay(b.thing) - lastDay(a.thing))
		.map(({ thing }) => thing);
	const rare = byCount.filter((thing) =>
		thing.articles.every(
			(article) =>
				rareStores.has(article.store) &&
				!isOld(latest(article).receipt.day, today),
		),
	);
	return rare.length >= MIN_RARE
		? {
				title: "From stores you rarely visit",
				things: rare.slice(0, MAX_IDEAS),
			}
		: { title: "Bought most", things: byCount.slice(0, MAX_IDEAS) };
}

const lastDay = ({ articles: [first] }: Thing): number =>
	latest(first).receipt.day;
