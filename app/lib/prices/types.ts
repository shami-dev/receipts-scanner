import type { FoodGroup, FoodPicture } from "~/lib/foods";
import type { Amount } from "~/lib/insights/types";

/**
 * What every receipt says about prices, in one piece (`PriceBook`). The server
 * writes it (`price-book.server.ts`) and the browser reads it: a search while
 * standing in a store can't wait for an answer from the server.
 */

export interface PriceReceipt {
	id: string;
	day: number;
	/** The chain, as it is shown. */
	store: string;
	address: string | null;
}

/** One time something was bought. Prices are per kg or litre, or per pack. */
export interface Purchase {
	receipt: PriceReceipt;
	/** Before any offer or card discount. */
	full: number;
	paid: number;
	/** Grams or millilitres of what is sold loose, and 0 of a pack. */
	weight: number;
	isOffer: boolean;
}

/** The same thing on the same shelf: one printed name and size in one store. */
export interface Article {
	store: string;
	/** As the latest receipt has it. */
	printed: string;
	/** The printed name without its size, accents or punctuation. */
	plain: string;
	isLoose: boolean;
	/** What a pack holds, or null when no receipt says. */
	size: number | null;
	unit: Amount["unit"];
	/** Sold by weight, and the receipts don't say how much it was. */
	isUnweighed: boolean;
	/** Two prices on one day: two things under one name. */
	isMixedUp: boolean;
	/** Oldest first, and never empty. */
	purchases: Purchase[];
}

/** One line of the price list: a product, or one kind of it. */
export interface Thing {
	/** "tomatoes", "tomatoes.plum". */
	key: string;
	/** "Plum tomatoes" */
	name: string;
	productTypeId: string;
	picture: FoodPicture;
	group: FoodGroup;
	/** Told apart by its printed name (`kinds.ts`). */
	isKind: boolean;
	/** Any two of it are the same food, whatever their names: loose bananas. */
	isAlike: boolean;
	/** What else it is found by: its categories, and its other names. */
	words: string;
	/** The store it was last bought in first. */
	articles: Article[];
}

export interface PriceStore {
	name: string;
	/** How many receipts are from it. */
	trips: number;
}

export interface PriceBook {
	today: number;
	/** The one most was spent in first. */
	stores: PriceStore[];
	/** By name. */
	things: Thing[];
}
