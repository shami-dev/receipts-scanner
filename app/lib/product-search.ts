/**
 * What the Product field offers: the products the typed text finds, and what an
 * item could be before anything is typed.
 *
 * Both look in the product list and in the names the account has added. Words
 * are compared without accents, and in all three languages the list has, so
 * "maca", "manzana" and "apples" find the same product.
 */

import {
	type AddedNames,
	homeOfProduct,
	productOf,
} from "~/lib/product-filing";
import { guessProducts } from "~/lib/product-guess";
import {
	LISTED_PRODUCTS,
	listedProduct,
	listedProductNamed,
} from "~/lib/product-list";
import {
	closeProductType,
	hasSameWords,
	isMisspelling,
	productTypeToSave,
	tidyProductType,
} from "~/lib/product-type-match";
import type {
	ItemPlace,
	ReceiptDraft,
	ReceiptItemDraft,
} from "~/lib/receipt-draft";
import {
	canonicalizeSubcategory,
	subcategoryById,
	subcategoryKey,
} from "~/lib/receipt-taxonomy";
import { type ScanPick, worthOffering } from "~/lib/scan-pick";

/** A product an item can be given: its name and where it lives. */
export interface ProductChoice extends ItemPlace {
	name: string;
}

export interface FoundProduct extends ProductChoice {
	/** The other word for it that the text matched, when its name doesn't. */
	via?: string;
}

const MAX_FOUND = 6;
const MAX_BEFORE_TYPING = 4;

/** One name for a product, split into words to compare. */
interface Term {
	text: string;
	words: string[];
	isName: boolean;
}

interface Searchable {
	product: ProductChoice;
	terms: Term[];
}

const wordsOf = (text: string): string[] =>
	text
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.replace(/['’]/g, "")
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

const searchable = (
	{ name, category, subcategory }: ProductChoice,
	words: readonly string[] = [],
): Searchable => ({
	product: { name, category, subcategory },
	terms: [name, ...words].map((text, i) => ({
		text,
		words: wordsOf(text),
		isName: i === 0,
	})),
});

/** Built on the first search, as a review can be finished without one. */
let listIndex: Searchable[] | undefined;

function searchableList(): Searchable[] {
	listIndex ??= LISTED_PRODUCTS.map((product) =>
		searchable(product, product.words),
	);
	return listIndex;
}

/** "cebolas" finds "cebola": a typed plural counts without its ending too. */
const singular = (word: string): string =>
	word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;

/** Whether a word on the list answers a typed one. */
type Fits = (word: string, typed: string) => boolean;

const startsWith: Fits = (word, typed) => word.startsWith(singular(typed));

/**
 * Reads past a slip too, but only in a word nothing here starts with: "cereja"
 * (cherry) is one letter from "cerveja" (beer), and a slip for neither.
 */
function pastTypos(index: Searchable[], typed: string[]): Fits {
	const unknown = new Set(
		typed.filter(
			(part) =>
				!index.some(({ terms }) =>
					terms.some(({ words }) =>
						words.some((word) => startsWith(word, part)),
					),
				),
		),
	);
	return (word, part) =>
		unknown.has(part) ? isMisspelling(word, part) : startsWith(word, part);
}

/**
 * How well a term answers the typed words, 0 for not at all: the whole term,
 * then one that starts with the text, then one that has every word somewhere.
 * A product's own name comes before its other words, and a short term before a
 * long one.
 */
function termScore(
	{ words, isName }: Term,
	typed: string[],
	fits: Fits,
): number {
	const term = words.join(" ");
	const text = typed.join(" ");
	if (term === text) return isName ? 100 : 96;
	if (term === singular(text)) return isName ? 98 : 94;
	if (term.startsWith(text)) {
		return (isName ? 84 : 78) - Math.min(12, words.length * 2);
	}
	const hasEvery = typed.every((part) =>
		words.some((word) => fits(word, part)),
	);
	return hasEvery ? (isName ? 62 : 54) - Math.min(16, words.length * 2) : 0;
}

function productsThatFit(
	index: Searchable[],
	typed: string[],
	fits: Fits,
): FoundProduct[] {
	return (
		index
			.flatMap(({ product, terms }) => {
				let best = { score: 0, term: terms[0] };
				for (const term of terms) {
					const score = termScore(term, typed, fits);
					if (score > best.score) best = { score, term };
				}
				if (best.score === 0) return [];
				// Only to explain a product whose own name doesn't: "shi" is in
				// "Dried shiitake", though "shiitake seco" answers it better.
				const [name] = terms;
				const via =
					termScore(name, typed, fits) > 0 ? undefined : best.term.text;
				return [{ product: { ...product, via }, score: best.score }];
			})
			// Stable, so equal scores stay in the list's own order.
			.sort((a, b) => b.score - a.score)
			.slice(0, MAX_FOUND)
			.map(({ product }) => product)
	);
}

/** The products the typed text finds, the likeliest first. */
export function searchProducts(
	text: string,
	added: readonly ProductChoice[],
): FoundProduct[] {
	const typed = wordsOf(text);
	if (typed.length === 0) return [];
	const index = [
		...searchableList(),
		...added.map((product) => searchable(product)),
	];
	const found = productsThatFit(index, typed, startsWith);
	if (found.length > 0) return found;
	// Nothing at all is often a typo: "Shitake".
	const meant = productsThatFit(index, typed, pastTypos(index, typed));
	if (meant.length > 0) return meant;
	// Or a name with its words run together: "Icecream".
	const close = closeProductType(
		text,
		index.map(({ product }) => product.name),
	);
	return index.flatMap(({ product }) =>
		product.name === close ? [product] : [],
	);
}

/**
 * The typed text as the name of a product to add, or null when it is too short
 * to be one or there is one with that name already.
 *
 * A listed product in `found`, what the text finds, also has it when the name
 * is only in another number or has a slip. With the words in another order it
 * has to be the first one found: "Chocolate milk" has the words of Milk
 * chocolate but finds Flavoured milk first, so it can be added. One the account
 * added has to have the very name: it could be the misspelt one of the two.
 */
export function nameToAdd(
	text: string,
	added: readonly ProductChoice[],
	found: readonly ProductChoice[],
): string | null {
	const name = tidyProductType(text);
	if (name.length < 2 || subcategoryKey(name) === "") return null;
	if (listedProductNamed(name) || namedLike(name, added)) return null;
	const isListedAs = (other: ProductChoice, i: number) =>
		!isAddedName(other.name) &&
		(closeProductType(name, [other.name]) !== undefined ||
			(i === 0 && hasSameWords(name, other.name)));
	if (found.some(isListedAs)) return null;
	return name.charAt(0).toUpperCase() + name.slice(1);
}

function namedLike(
	name: string,
	products: readonly ProductChoice[],
): ProductChoice | undefined {
	const key = subcategoryKey(name);
	return products.find((product) => subcategoryKey(product.name) === key);
}

/**
 * The products the account has added, and the ones this draft is about to add
 * or has moved: the draft's place for one is where Save will put it.
 */
export function addedProductsOn(
	draft: ReceiptDraft,
	added: AddedNames,
): ProductChoice[] {
	const byKey = new Map<string, ProductChoice>();
	for (const [subcategoryId, names] of Object.entries(added)) {
		const place = subcategoryById(subcategoryId);
		if (!place) continue;
		for (const name of names) {
			byKey.set(subcategoryKey(name), {
				name,
				category: place.category,
				subcategory: place.name,
			});
		}
	}
	for (const { item } of draft.items) {
		const name = productOf(item);
		if (name === null || !isAddedName(name)) continue;
		const { category } = item;
		const subcategory = canonicalizeSubcategory(category, item.subcategory);
		if (subcategory === null) continue;
		const key = subcategoryKey(name);
		byKey.set(key, {
			name: byKey.get(key)?.name ?? name,
			category,
			subcategory,
		});
	}
	return [...byKey.values()];
}

/** Whether a product with this name is, or would be, one of the account's own. */
export const isAddedName = (name: string): boolean =>
	listedProductNamed(name) === undefined;

function listedChoice(id: string): ProductChoice[] {
	const product = listedProduct(id);
	return product ? [searchable(product).product] : [];
}

/**
 * What an item could be, before anything is typed: the product it is now, what
 * the scan was choosing between, then what its printed name looks like.
 */
export function productsBeforeTyping({
	item,
}: ReceiptItemDraft): FoundProduct[] {
	const name = productOf(item);
	const named = listedProductNamed(productTypeToSave(item));
	const now = named
		? listedChoice(named.id)
		: name === null
			? []
			: [{ name, category: item.category, subcategory: item.subcategory }];
	const offered = [
		...now,
		...(item.scanPick?.choices ?? []).flatMap(listedChoice),
		...worthOffering(guessProducts(item.rawName, MAX_BEFORE_TYPING)).flatMap(
			listedChoice,
		),
	];
	const byName = new Map(offered.map((product) => [product.name, product]));
	return [...byName.values()].slice(0, MAX_BEFORE_TYPING);
}

export interface QuestionChoice {
	product: ProductChoice;
	/** Whether the item is that one now. */
	isPicked: boolean;
	/** Whether picking it adds it to the account's products. */
	isNew: boolean;
}

/**
 * What to pick from when the scan wasn't sure of an item, or found nothing on
 * the list for it: the name it suggests to add, then the listed ones. Empty
 * when it was sure. It stays once answered, so an answer can be changed.
 */
export function questionChoices(
	entry: ReceiptItemDraft,
	added: readonly ProductChoice[],
): QuestionChoice[] {
	const { scanPick } = entry.item;
	if (!scanPick) return [];
	const now = productOf(entry.item);
	const nowKey = now === null ? null : subcategoryKey(now);
	const listed = (scanPick.choices ?? []).flatMap(listedChoice);
	const suggestedName =
		scanPick.productId === null ? scanPick.suggested?.name : undefined;
	const suggested =
		suggestedName === undefined || repeatsOneOf(listed, suggestedName)
			? []
			: [productCalled(suggestedName, entry, added)];
	const byName = new Map(
		[...suggested, ...listed].map((product) => [product.name, product]),
	);
	return [...byName.values()].map((product) => ({
		product,
		isPicked: subcategoryKey(product.name) === nowKey,
		isNew: isAddedName(product.name) && !namedLike(product.name, added),
	}));
}

/**
 * Whether a name is only another spelling of one of these listed products, by
 * the rule the search has for it (`nameToAdd`). It searches only when one has
 * the same words, as this runs on every render.
 */
function repeatsOneOf(listed: ProductChoice[], name: string): boolean {
	return (
		listed.some((product) => hasSameWords(name, product.name)) &&
		nameToAdd(name, [], searchProducts(name, [])) === null
	);
}

/**
 * The product with this name, with the place it has. A new one goes where the
 * item is already under that name or where the scan suggested, and otherwise
 * nowhere yet, so its category is asked for before Save.
 *
 * It isn't guessed from the closest listed product. Tried on the list itself,
 * each product placed by the others, that was right for 1 in 4, and a wrong
 * place is easy to miss.
 */
export function productCalled(
	name: string,
	{ item }: ReceiptItemDraft,
	added: readonly ProductChoice[],
): ProductChoice {
	const known = listedProductNamed(name);
	if (known) return searchable(known).product;
	const own = namedLike(name, added);
	if (own) return own;
	const now = productOf(item);
	if (now !== null && subcategoryKey(now) === subcategoryKey(name)) {
		return { name, category: item.category, subcategory: item.subcategory };
	}
	return { name, ...placeForNew(name, item.scanPick) };
}

function placeForNew(name: string, scanPick: ScanPick | undefined): ItemPlace {
	const suggested = scanPick?.suggested;
	const place =
		suggested?.subcategoryId !== undefined &&
		subcategoryKey(suggested.name) === subcategoryKey(name)
			? subcategoryById(suggested.subcategoryId)
			: undefined;
	return place
		? { category: place.category, subcategory: place.name }
		: { category: "OTHER", subcategory: "" };
}

/**
 * Whether saving moves a product the account has added, from the place it has
 * on its other receipts.
 */
export function movesAddedProduct(
	{ item }: ReceiptItemDraft,
	added: AddedNames,
): boolean {
	const name = productOf(item);
	if (name === null || !isAddedName(name)) return false;
	const home = homeOfProduct(name, added);
	const subcategory = canonicalizeSubcategory(item.category, item.subcategory);
	return (
		home !== undefined &&
		subcategory !== null &&
		(home.category !== item.category || home.subcategory !== subcategory)
	);
}
