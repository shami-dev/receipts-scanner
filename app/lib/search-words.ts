import { singularForms } from "~/lib/product-type-match";

/** How a typed word finds a name: a store, a product or what a receipt prints. */

/** Lowercase, unaccented words, with punctuation read as a space. */
export function wordsOf(text: string): string[] {
	return text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((word) => word !== "");
}

/**
 * The words a name can be found by. `COCA-COLA` and `WELL'S` are read both as
 * two words and as one, so either way of typing them works.
 */
export function nameWords(name: string): string[] {
	return [
		...new Set([...wordsOf(name), ...wordsOf(name.replace(/['’´.-]/g, ""))]),
	];
}

/**
 * Whether a typed word finds a word of a name: the start of it, or its
 * singular or plural. Not any part of it: "tea" would find steak, and "chá"
 * every receipt from Auchan.
 */
export function findsWord(typed: string, word: string): boolean {
	return (
		word.startsWith(typed) ||
		singularForms(typed).includes(word) ||
		singularForms(word).includes(typed)
	);
}
