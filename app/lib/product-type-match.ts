/**
 * Telling a new product type from one already saved under another spelling.
 *
 * A name that isn't on the product list can be any text, so "Finger lime" and
 * "Finger limes" can both be saved, and everything that groups by product type
 * then sees two products.
 * Names that differ only in case, accents or punctuation already share a key
 * (`subcategoryKey`); this finds the ones that don't but look like the same
 * word: a plural, "Ice Cream" beside "Icecream", a small typo.
 *
 * Being wrong must stay cheap, so nothing here renames or merges anything. At
 * most a new name isn't offered, beside the one it repeats. And it leans
 * towards saying nothing: "Red Apples" and "Green Apples", or "Salted Butter"
 * and "Unsalted Butter", are different products.
 */

import { subcategoryKey } from "~/lib/receipt-taxonomy";

/** Shortest singular a plural is looked for in: "Pea" and "Peas". */
const MIN_SINGULAR = 3;

/** A name's words, as `subcategoryKey` spells them. "Mac & Cheese" has no "and". */
function wordsOf(name: string): string[] {
	return subcategoryKey(name)
		.split("-")
		.filter((word) => word !== "" && word !== "and");
}

/** The word, and every singular it could be the English plural of. */
export function singularForms(word: string): string[] {
	const forms = [word];
	const add = (ending: string, singular: string) => {
		const stem = word.slice(0, -ending.length);
		if (word.endsWith(ending) && stem.length + singular.length >= MIN_SINGULAR)
			forms.push(stem + singular);
	};
	if (!word.endsWith("ss")) add("s", "");
	if (/(?:[sxzo]|ch|sh)es$/.test(word)) add("es", "");
	add("ies", "y");
	add("ves", "f");
	add("ves", "fe");
	return forms;
}

/**
 * Whether two words are one small slip apart. The shorter the word, the more
 * likely one letter makes it another real one ("Pear" and "Peas", "Butter" and
 * "Batter"), so each kind of slip has its own shortest word, and the first
 * letter always has to match ("Roasted" and "Toasted").
 */
function isTypo(a: string, b: string): boolean {
	const [short, long] = a.length <= b.length ? [a, b] : [b, a];
	if (short[0] !== long[0]) return false;
	let at = 0;
	while (at < short.length && short[at] === long[at]) at++;

	if (long.length === short.length + 1) {
		if (short.slice(at) !== long.slice(at + 1)) return false;
		const doubled = long[at] === long[at - 1];
		return short.length >= (doubled ? 4 : 6);
	}
	if (long.length !== short.length || at === short.length) return false;
	const swapped =
		short[at] === long[at + 1] &&
		short[at + 1] === long[at] &&
		short.slice(at + 2) === long.slice(at + 2);
	if (swapped) return short.length >= 5;
	return short.length >= 7 && short.slice(at + 1) === long.slice(at + 1);
}

type WordMatch = "same" | "plural" | "typo" | null;

function matchWords(a: string, b: string): WordMatch {
	if (a === b) return "same";
	// "Vitamin B6" and "Vitamin B12", "7up": a number is never a slip.
	if (/\d/.test(a + b)) return null;
	const formsOfA = singularForms(a);
	const formsOfB = singularForms(b);
	if (formsOfA.some((form) => formsOfB.includes(form))) return "plural";
	return formsOfA.some((x) => formsOfB.some((y) => isTypo(x, y)))
		? "typo"
		: null;
}

/** Whether two words are the same one with a small slip, in the singular or the plural. */
export function isMisspelling(a: string, b: string): boolean {
	return matchWords(a, b) === "typo";
}

/**
 * How far apart two names are, or `null` when they are different products: 0
 * for the same words, 1 for a singular and its plural, 2 for a typo.
 *
 * Words are compared in order and none may be missing, because an extra word
 * or another order is usually another product: "Milk" and "Oat Milk", "Milk
 * Chocolate" and "Chocolate Milk". Only one word may hold a typo.
 */
export function nameDistance(a: string, b: string): number | null {
	const wordsOfA = wordsOf(a);
	const wordsOfB = wordsOf(b);
	const joined = wordsOfA.join("");
	if (joined === "") return null;
	if (joined === wordsOfB.join("")) {
		const sameWords = wordsOfA.join(" ") === wordsOfB.join(" ");
		return sameWords || !/\d/.test(joined) ? 0 : null;
	}
	if (wordsOfA.length !== wordsOfB.length) return null;
	const matches = wordsOfA.map((word, i) => matchWords(word, wordsOfB[i]));
	const typos = matches.filter((match) => match === "typo").length;
	if (matches.includes(null) || typos > 1) return null;
	return typos === 1 ? 2 : 1;
}

/**
 * Whether two names are the same words in any order, with at most one slip:
 * "Shiitake dried" and "Dried shiitake".
 *
 * Another order can also be another product, as `nameDistance` says, so this
 * alone doesn't make two names one product.
 */
export function hasSameWords(a: string, b: string): boolean {
	if (nameDistance(a, b) !== null) return true;
	let toFind = wordsOf(a);
	const left = wordsOf(b);
	if (toFind.length === 0 || toFind.length !== left.length) return false;
	let typos = 0;
	// The best matches first, so that a word isn't taken by one merely like it.
	for (const kind of ["same", "plural", "typo"] as const) {
		toFind = toFind.filter((word) => {
			const at = left.findIndex((other) => matchWords(word, other) === kind);
			if (at === -1) return true;
			left.splice(at, 1);
			if (kind === "typo") typos++;
			return false;
		});
	}
	return toFind.length === 0 && typos <= 1;
}

/** The saved name that `name` would be filed under as it is, if there is one. */
export function savedProductType(
	name: string,
	saved: readonly string[],
): string | undefined {
	const key = subcategoryKey(name);
	return key === ""
		? undefined
		: saved.find((other) => subcategoryKey(other) === key);
}

/**
 * The saved name a new one is probably another spelling of, the likeliest
 * first. `undefined` when none is close, and when the name is saved already.
 */
export function closeProductType(
	name: string,
	saved: readonly string[],
): string | undefined {
	if (savedProductType(name, saved) !== undefined) return undefined;
	let closest: { name: string; distance: number } | undefined;
	for (const other of saved) {
		const distance = nameDistance(name, other);
		if (distance === null) continue;
		if (closest === undefined || distance < closest.distance)
			closest = { name: other, distance };
	}
	return closest?.name;
}

/** A name without stray spaces. Its capitals stay as they were typed. */
export function tidyProductType(name: string): string {
	return name.trim().replace(/\s+/g, " ");
}

/** The product type an item is saved with: its printed name when none is given. */
export function productTypeToSave(item: {
	productType: string;
	rawName: string;
}): string {
	return tidyProductType(item.productType) || item.rawName.trim();
}
