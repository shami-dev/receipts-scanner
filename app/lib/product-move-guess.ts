/**
 * Where a product saved before there was a product list should go, worked out
 * from its name, its subcategory and the names printed on receipts.
 *
 * Only ever a suggestion: `npm run db:move-to-product-list` writes it to a file
 * for a person to check. So what matters most is telling the ones that need
 * looking at from the ones that don't.
 */

import { homeIdOf } from "~/lib/product-filing";
import { guessProducts } from "~/lib/product-guess";
import {
	LISTED_PRODUCTS,
	type ListedProduct,
	listedProductNamed,
} from "~/lib/product-list";
import { closeProductType, nameDistance } from "~/lib/product-type-match";
import {
	getSubcategoriesForCategory,
	type Subcategory,
	subcategoryById,
	subcategoryKey,
	subcategoryNamed,
} from "~/lib/receipt-taxonomy";

/** Where an old product goes: one on the list, or one of the account's own. */
export type Destination =
	| { product: ListedProduct }
	| { name: string; place: Subcategory };

/** What there is to go by. */
export interface OldName {
	name: string;
	subcategoryId: string;
	/** As receipts print it, the most bought first. */
	printedNames: readonly string[];
}

export interface Suggestion {
	to: Destination;
	/**
	 * - `sure`: the name is a listed product's, or another word the list has
	 *   for it.
	 * - `unsure`: the best guess, for a person to decide.
	 * - `unlisted`: nothing on the list is close, so it stays what it is.
	 */
	certainty: "sure" | "unsure" | "unlisted";
	/** Other listed products it could be, for an unsure one. */
	others: ListedProduct[];
}

/** How many of the printed names say something about the product. */
const PRINTED_NAMES_READ = 3;
const MAX_OTHERS = 2;
/** From here on a match on words is worth asking about. */
const WORTH_ASKING = 0.6;
/** The same for a product of another category: nearly the whole name. */
const WORTH_ASKING_ELSEWHERE = 0.9;

/**
 * Whether something can be filed in this subcategory today. Not in a retired
 * one, nor in one from before the subcategories were a fixed list.
 */
export function isOpenSubcategory(subcategoryId: string): boolean {
	const place = subcategoryById(subcategoryId);
	return (
		place !== undefined &&
		getSubcategoriesForCategory(place.category).some(
			(name) => name === place.name,
		)
	);
}

/** Whether a name is one of the product's own words, or only its plural. */
const isWordFor = (name: string, { name: listed, words }: ListedProduct) =>
	[listed, ...words].some((word) => {
		const distance = nameDistance(name, word);
		return distance === 0 || distance === 1;
	});

/**
 * Listed products that look like it, the likeliest first. One where the
 * product already was comes before one that only shares its words: "Orange" in
 * Juice is no fruit, and "Kale chips" in Crisps & Popcorn are no kale.
 */
function lookalikes({
	name,
	subcategoryId,
	printedNames,
}: OldName): { product: ListedProduct; score: number }[] {
	const category = subcategoryById(subcategoryId)?.category;
	const canStay = isOpenSubcategory(subcategoryId);
	const read = printedNames.slice(0, PRINTED_NAMES_READ);
	const found = new Map<ListedProduct, { byName: number; byPrint: number }>();
	const entryOf = (product: ListedProduct) => {
		const entry = found.get(product) ?? { byName: 0, byPrint: 0 };
		found.set(product, entry);
		return entry;
	};
	for (const { product, score } of guessProducts(name, 10)) {
		entryOf(product).byName = score;
	}
	for (const printed of read) {
		for (const { product, score } of guessProducts(printed, 10)) {
			entryOf(product).byPrint += score / read.length;
		}
	}
	return [...found]
		.map(([product, { byName, byPrint }]) => {
			const isHome = homeIdOf(product) === subcategoryId;
			const isNear = product.category === category;
			return {
				product,
				// What is printed only counts for something in the same place.
				match: Math.max(byName, isHome ? byPrint : 0),
				needed: isNear || !canStay ? WORTH_ASKING : WORTH_ASKING_ELSEWHERE,
				score: byName + byPrint * 0.3 + (isHome ? 0.3 : isNear ? 0.15 : 0),
			};
		})
		.filter(({ match, needed }) => match >= needed)
		.sort((a, b) => b.score - a.score);
}

function otherFood(): Subcategory {
	const found = subcategoryNamed("Other Food");
	if (!found) throw new Error("There is no subcategory for other food.");
	return found;
}

const unsure = (
	product: ListedProduct,
	others: ListedProduct[],
): Suggestion => ({
	to: { product },
	certainty: "unsure",
	others: [...new Set(others)]
		.filter((other) => other !== product)
		.slice(0, MAX_OTHERS),
});

/** What to call something that has no letter or digit in its name. */
const UNNAMED = "Unnamed";

export function suggestDestination(old: OldName): Suggestion {
	const { name, subcategoryId, printedNames } = old;
	const place = subcategoryById(subcategoryId);
	const isOpen = isOpenSubcategory(subcategoryId);
	if (subcategoryKey(name) === "") {
		return {
			to: { name: UNNAMED, place: isOpen && place ? place : otherFood() },
			certainty: "unsure",
			others: [],
		};
	}
	const alike = lookalikes(old);
	const listed = listedProductNamed(name);
	if (listed) {
		// "Tuna" among the canned fish is on the list, but as the fresh one.
		const [rival] = alike.filter(
			({ product }) =>
				homeIdOf(listed) !== subcategoryId &&
				homeIdOf(product) === subcategoryId,
		);
		return rival
			? unsure(rival.product, [listed])
			: { to: { product: listed }, certainty: "sure", others: [] };
	}

	const meant = LISTED_PRODUCTS.filter(
		(product) =>
			product.category === place?.category && isWordFor(name, product),
	);
	const meantHere = meant.filter(
		(product) => homeIdOf(product) === subcategoryId,
	);
	const [only] = meant.length === 1 ? meant : meantHere;
	if (only && (meant.length === 1 || meantHere.length === 1)) {
		return { to: { product: only }, certainty: "sure", others: [] };
	}

	const closeName = closeProductType(
		name,
		LISTED_PRODUCTS.map((product) => product.name),
	);
	const close = closeName ? listedProductNamed(closeName) : undefined;
	const guesses = [
		...meantHere,
		...meant,
		...(close && close.category === place?.category ? [close] : []),
		...alike.map(({ product }) => product),
		...(close ? [close] : []),
	];
	if (guesses.length > 0) return unsure(guesses[0], guesses);

	if (place && isOpen) {
		return { to: { name, place }, certainty: "unlisted", others: [] };
	}
	// It can't stay where it is, so even a weak match says more than nothing.
	const weak = [name, ...printedNames]
		.flatMap((text) => guessProducts(text, 10))
		.find(({ product }) => product.category === place?.category);
	const home = (weak && subcategoryById(homeIdOf(weak.product))) ?? otherFood();
	return { to: { name, place: home }, certainty: "unsure", others: [] };
}
