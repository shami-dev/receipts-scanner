/**
 * Telling a new product type from one already saved under another spelling.
 *
 * Product types have no fixed list, so "Banana" and "Bananas" can both be
 * saved, and everything that groups by product type then sees two products.
 * Names that differ only in case, accents or punctuation already share a key
 * (`subcategoryKey`); this finds the ones that don't but look like the same
 * word: a plural, "Ice Cream" beside "Icecream", a small typo.
 *
 * It only ever suggests. Being wrong must stay cheap, so nothing here renames
 * or merges anything, and it leans towards saying nothing: "Red Apples" and
 * "Green Apples", or "Salted Butter" and "Unsalted Butter", are different
 * products.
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

export interface ProductTypeSearch {
	/** Saved names to offer, the likeliest first. */
	names: string[];
	/** The typed name, tidied, when it could be added as a new one. */
	add: string | null;
	/**
	 * Whether the first choice is likely enough for Enter to pick it: the same
	 * name or a close one, or nothing saved to confuse it with. Not a name that
	 * only starts the same, as "Grape" is no unfinished "Grapefruit".
	 */
	sure: boolean;
}

/** What the Product type list offers for the text typed so far. */
export function searchProductTypes(
	typed: string,
	saved: readonly string[],
): ProductTypeSearch {
	const key = subcategoryKey(typed);
	const rank = (name: string): number | null => {
		const other = subcategoryKey(name);
		if (other === key) return 0;
		const distance = nameDistance(typed, name);
		if (distance !== null) return 1 + distance;
		const at = other.indexOf(key);
		if (at === -1) return null;
		// Names the text could be the start of, one more letter before one more
		// word, then names that have it further in.
		if (at === 0) return other[key.length] === "-" ? 5 : 4;
		return other[at - 1] === "-" ? 6 : 7;
	};
	const found = saved
		.flatMap((name) => {
			const at = key === "" ? null : rank(name);
			return at === null ? [] : [{ name, rank: at }];
		})
		.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
	const first = found[0]?.rank;
	return {
		names: found.map((match) => match.name),
		add: key === "" || first === 0 ? null : tidyProductType(typed),
		sure: first === undefined || first <= 3,
	};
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
