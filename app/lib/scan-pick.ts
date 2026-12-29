/**
 * What the scan made of an item's printed name, kept with the item until its
 * receipt is saved, so review can ask about the ones that need it.
 */

import { guessProducts, type ProductGuess } from "~/lib/product-guess";
import type { ListedProduct, ListedProductId } from "~/lib/product-list";

export interface ScanPick {
	/**
	 * The product picked from the list, or null when nothing on it fits. For an
	 * item the account has answered before it is that answer, which can be any
	 * product's key (`product-filing.ts`).
	 */
	productId: string | null;
	/**
	 * Listed products to ask about, the best first. Beside a pick, up to four
	 * with the pick among them, and only there when it is unsure. Beside none,
	 * the closest on the list, of which there may be none.
	 */
	choices?: string[];
	/** The product to add when nothing fits, if the name says enough for one. */
	suggested?: {
		name: string;
		/** Where it would go, if the scan could say. An id, as a subcategory's name can change. */
		subcategoryId?: string;
	};
	/** Set once someone has picked a product on review, the scan's own included. */
	answered?: true;
}

/** Whether the scan left something to ask that nobody has answered yet. */
export function isUnanswered(pick: ScanPick | undefined): boolean {
	return (
		pick !== undefined &&
		!pick.answered &&
		(pick.productId === null || pick.choices !== undefined)
	);
}

/** How sure a printed-name match has to be before it questions a pick. */
const SURE_MATCH = 0.6;
/** A pick among this many of the best matches isn't questioned. */
const EXPECTED_AMONG = 3;
const MAX_CHOICES = 4;
const MAX_CLOSEST = 3;

/**
 * The matches worth offering: the strong ones, and weaker ones from the same
 * subcategory as the best.
 */
export function worthOffering(guesses: ProductGuess[]): ListedProductId[] {
	const [best] = guesses;
	return guesses
		.filter(
			({ product, score }) =>
				score >= SURE_MATCH ||
				(score >= 0.5 && product.subcategory === best.product.subcategory),
		)
		.map(({ product }) => product.id);
}

/**
 * The scan's pick from the list, and whether to question it. That is decided
 * here and not by the model, which is as sure of its wrong answers as of its
 * right ones: the pick is unsure when the printed name clearly looks like
 * something and the pick isn't among the closest.
 */
export function pickOf(printedName: string, product: ListedProduct): ScanPick {
	const guesses = guessProducts(printedName, MAX_CHOICES);
	const [best] = guesses;
	const unsure =
		best !== undefined &&
		best.score >= SURE_MATCH &&
		!guesses
			.slice(0, EXPECTED_AMONG)
			.some((guess) => guess.product.id === product.id);
	if (!unsure) return { productId: product.id };
	const choices = new Set<string>([product.id, ...worthOffering(guesses)]);
	return {
		productId: product.id,
		choices: [...choices].slice(0, MAX_CHOICES),
	};
}

/**
 * What to offer when the scan found nothing on the list: a product to add, and
 * the closest listed ones, by the printed name and by the name it suggests.
 */
export function noPickOf(
	printedName: string,
	suggested: ScanPick["suggested"],
): ScanPick {
	const guesses = [
		...guessProducts(printedName),
		...(suggested ? guessProducts(suggested.name) : []),
	].sort((a, b) => b.score - a.score);
	const choices = new Set<string>(guesses.map(({ product }) => product.id));
	return {
		productId: null,
		choices: [...choices].slice(0, MAX_CLOSEST),
		...(suggested && { suggested }),
	};
}
