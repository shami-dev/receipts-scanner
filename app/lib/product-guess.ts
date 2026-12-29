/**
 * Which listed products a printed name looks like, from its words alone.
 *
 * Receipts cut words short and leave them out, so this can't say what an item
 * is, only what it resembles. It is there to question the scan's pick and to
 * offer something to choose from (`scan-pick.ts`), never to file anything.
 */

import { LISTED_PRODUCTS, type ListedProduct } from "~/lib/product-list";

export interface ProductGuess {
	product: ListedProduct;
	/** 0.45 to about 1. */
	score: number;
}

/** A name for a product, as the words that say something. */
interface Term {
	words: string[];
	/** Whether it is the product's own name, which wins a tie. */
	isName: boolean;
}

const wordsOf = (text: string): string[] =>
	text
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.replace(/['’]/g, "")
		.split(/[^a-z0-9]+/)
		.filter((word) => word !== "" && !NOISE.test(word));

/** Sizes, counts, packaging and little words: on a receipt, but no product. */
const NOISE =
	/^(\d+[a-z]*|x\d+|kg|g|gr|grs|mg|ml|cl|l|lt|un|uni|unid|unids|uds|pcs|pack|emb|embalado|aprox|classe|m|bio|de|do|da|dos|das|c|s|e|a|o|the|in|and|of|marca)$/;

/** Below this a match is mostly a coincidence of one word. */
const MIN_SCORE = 0.45;

/** Built on the first guess, as most pages that load this never make one. */
let index: { product: ListedProduct; terms: Term[] }[] | undefined;

function termsByProduct() {
	index ??= LISTED_PRODUCTS.map((product) => ({
		product,
		terms: [product.name, ...product.words]
			.map((text, i) => ({ words: wordsOf(text), isName: i === 0 }))
			.filter((term) => term.words.length > 0),
	}));
	return index;
}

/** How well a printed word answers one on the list: in full, or cut short. */
function wordScore(word: string, printed: string): number {
	if (printed === word) return 1;
	if (word.startsWith(printed)) {
		const rest = word.slice(printed.length);
		if (rest === "s" || rest === "es") return 1;
		return printed.length >= 3 ? 0.7 : 0;
	}
	if (printed.startsWith(word)) {
		if (printed.length === word.length + 1 && printed.endsWith("s")) return 1;
		return word.length >= 4 ? 0.7 : 0;
	}
	return 0;
}

/** Mostly how much of the term was printed, then how much of the print it explains. */
function termScore(
	{ words, isName }: Term,
	printedCount: number,
	scoreOf: (word: string) => number,
): number {
	const found = words.reduce((sum, word) => sum + scoreOf(word), 0);
	if (found === 0) return 0;
	return (
		(found / words.length) * 0.62 +
		(found / printedCount) * 0.38 +
		(isName ? 0.01 : 0)
	);
}

/** The listed products a printed name looks like, the likeliest first. */
export function guessProducts(printedName: string, limit = 3): ProductGuess[] {
	const printed = wordsOf(printedName);
	if (printed.length === 0) return [];
	// The list says most of its words many times over, and a review does this
	// for every item on the receipt.
	const scores = new Map<string, number>();
	const scoreOf = (word: string): number => {
		const known = scores.get(word);
		if (known !== undefined) return known;
		const score = Math.max(...printed.map((other) => wordScore(word, other)));
		scores.set(word, score);
		return score;
	};
	return (
		termsByProduct()
			.map(({ product, terms }) => ({
				product,
				score: Math.max(
					...terms.map((term) => termScore(term, printed.length, scoreOf)),
				),
			}))
			.filter(({ score }) => score >= MIN_SCORE)
			// Stable, so equal scores stay in the list's own order.
			.sort((a, b) => b.score - a.score)
			.slice(0, limit)
	);
}
