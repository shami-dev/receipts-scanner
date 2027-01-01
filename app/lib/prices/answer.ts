import { groupBy } from "~/lib/insights/amounts";
import {
	CLEARLY,
	isOld,
	latest,
	type Per,
	perOf,
	rateOf,
} from "~/lib/prices/rates";
import type { Article, PriceBook, Purchase, Thing } from "~/lib/prices/types";

/**
 * "Coconut milk": what it costs, in which size, and where. Numbers only; the
 * words are in `answer-words.ts`.
 *
 * - The same thing in several sizes is compared by the litre or kilo.
 * - Different brands stand side by side by the litre or kilo when every size
 *   is known, but none is called the cheapest. Without sizes they are listed.
 * - Each size in each store stands for its latest full price. One older than a
 *   year is shown with its year and left out of the range.
 * - A purchase without a size is the pack that cost the same in that store.
 */

/** One size of one thing in one store. */
export interface Offer {
	article: Article;
	/** Cents for the pack, or a kilo or litre of what is sold loose. */
	price: number;
	/** Cents a kilo, litre or dozen, and 0 when the size isn't known. */
	rate: number;
	per: Per | null;
	/** Its weight isn't on the receipts, so its price says little. */
	isUnsure: boolean;
	isOld: boolean;
	/** Newest first. */
	purchases: Purchase[];
}

export interface PackSize {
	/** "400ml", or "loose". */
	key: string;
	/** Null for what is sold loose. */
	size: number | null;
	unit: Article["unit"];
	offers: Offer[];
	low: number;
	high: number;
	/** The best rate it was seen for. */
	rate: number;
	per: Per;
	/** How tall to draw it beside the biggest one, 0–1. */
	height: number;
	isBest: boolean;
}

export interface StoreOffers {
	store: string;
	/** Its place among the stores by money spent, which gives it its colour. */
	rank: number;
	/** The latest purchase of any of them there. */
	last: Purchase;
	offers: Offer[];
}

export interface Answer {
	thing: Thing;
	/** Everything known, the cheapest store first. */
	stores: StoreOffers[];
	/** How many of those have a price that counts. */
	storesCounted: number;
	/** The prices that count: none too old, or all when every one is. */
	counted: Offer[];
	/** Cheapest first, or null where sizes are missing. */
	best: Offer | null;
	/** The best store is clearly cheaper than the next. */
	isClear: boolean;
	/** Smallest first. With one size or none there is no shelf to show. */
	packs: PackSize[];
	/** Every size is known, in one measure. */
	isRated: boolean;
	/** There are different brands or kinds among them. */
	isMixed: boolean;
	isUnsure: boolean;
	isOld: boolean;
}

export const packKey = ({ article }: Offer): string =>
	article.isLoose ? "loose" : `${article.size ?? ""}${article.unit}`;

/** `articles` are the ones a search found, or all there are. */
export function answerFor(
	book: PriceBook,
	thing: Thing,
	articles: readonly Article[] = thing.articles,
): Answer {
	const offers = offersOf(thing, articles, book.today);
	const sure = offers.filter(({ isOld, isUnsure }) => !isOld && !isUnsure);
	const counted = sure.length > 0 ? sure : offers;
	const isRated =
		counted.every(({ rate }) => rate > 0) &&
		new Set(counted.map(({ per }) => per)).size === 1;
	const isMixed =
		new Set(offers.flatMap((o) => brandOf(thing, o) ?? [])).size > 1;
	const worth = ({ rate, price }: Offer) => (isRated ? rate : price);

	const stores = storesOf(book, offers, worth);
	const ranked = stores
		.map((store) => store.offers.filter((offer) => counted.includes(offer)))
		.filter((own) => own.length > 0)
		.map((own) => own.reduce((a, b) => (worth(b) < worth(a) ? b : a)))
		.sort((a, b) => worth(a) - worth(b));
	const [first, second] = ranked;
	const packs = isRated ? packsOf(counted) : [];
	const [best, next] = [...packs].sort((a, b) => a.rate - b.rate);
	if (!isMixed && next && best.rate <= next.rate * (1 - CLEARLY)) {
		best.isBest = true;
	}
	return {
		thing,
		stores: isRated
			? stores.sort(
					(a, b) =>
						placeIn(ranked, a) - placeIn(ranked, b) ||
						b.last.receipt.day - a.last.receipt.day,
				)
			: stores,
		storesCounted: ranked.length,
		counted,
		best: isRated ? first : null,
		isClear:
			isRated &&
			!isMixed &&
			second !== undefined &&
			first.rate <= second.rate * (1 - CLEARLY),
		packs,
		isRated,
		isMixed,
		isUnsure: counted.every(({ isUnsure }) => isUnsure),
		isOld: offers.every(({ isOld }) => isOld),
	};
}

/** Where a store stands by price, and last when no price of its own counts. */
function placeIn(ranked: readonly Offer[], { store }: StoreOffers): number {
	const at = ranked.findIndex(({ article }) => article.store === store);
	return at < 0 ? ranked.length : at;
}

/** What tells brands apart, or null when its price says nothing anyway. */
function brandOf(thing: Thing, { article, isUnsure, per }: Offer) {
	if (isUnsure) return null;
	const isAlike = thing.isAlike || (thing.isKind && article.isLoose);
	return isAlike ? (per ?? "?") : article.plain;
}

function offersOf(
	thing: Thing,
	articles: readonly Article[],
	today: number,
): Offer[] {
	const isSized = ({ isLoose, size }: Article) => isLoose || size !== null;
	const shelves: Article[] = [];
	// The ones with a size first, for those without to find their own among.
	for (const article of [
		...articles.filter(isSized),
		...articles.filter((article) => !isSized(article)),
	]) {
		const at = shelves.findIndex((shelf) => isSameShelf(shelf, article));
		if (at < 0) {
			shelves.push(article);
			continue;
		}
		const purchases = [...shelves[at].purchases, ...article.purchases].sort(
			(a, b) => a.receipt.day - b.receipt.day,
		);
		shelves[at] = { ...shelves[at], purchases };
	}
	return shelves.map((article): Offer => {
		const isUnsure =
			article.isUnweighed ||
			article.isMixedUp ||
			(thing.isAlike && !isSized(article));
		const last = latest(article);
		return {
			article,
			price: last.full,
			rate: isUnsure ? 0 : rateOf(article, last.full),
			per: isUnsure ? null : perOf(article),
			isUnsure,
			isOld: isOld(last.receipt.day, today),
			purchases: [...article.purchases].reverse(),
		};
	});
}

/** Whether a pack is the one on the shelf already, its size printed or not. */
function isSameShelf(shelf: Article, article: Article): boolean {
	if (shelf.isLoose || article.isLoose || shelf.store !== article.store) {
		return false;
	}
	if (shelf.size === article.size && shelf.plain === article.plain) return true;
	if (article.size !== null || shelf.size === null) return false;
	const prices = new Set(shelf.purchases.map(({ full }) => full));
	return article.purchases.every(({ full }) => prices.has(full));
}

function packsOf(offers: readonly Offer[]): PackSize[] {
	const biggest = Math.max(
		1,
		...offers.map(({ article }) => article.size ?? 0),
	);
	return [...groupBy(offers, packKey)]
		.map(([key, own]): PackSize => {
			const { size, unit } = own[0].article;
			const prices = own.map(({ price }) => price);
			return {
				key,
				size,
				unit,
				offers: own,
				low: Math.min(...prices),
				high: Math.max(...prices),
				rate: Math.min(...own.map(({ rate }) => rate)),
				per: own[0].per ?? "kg",
				// By volume, as packs are: one with twice as much is a little taller.
				height: size ? Math.max(0.46, Math.cbrt(size / biggest)) : 1,
				isBest: false,
			};
		})
		.sort((a, b) => (a.size ?? 0) - (b.size ?? 0));
}

/** The latest visited first, and in each what costs least. */
function storesOf(
	{ stores }: PriceBook,
	offers: readonly Offer[],
	worth: (offer: Offer) => number,
): StoreOffers[] {
	return [...groupBy(offers, ({ article }) => article.store)]
		.map(([store, own]) => ({
			store,
			rank: stores.findIndex(({ name }) => name === store),
			last: own
				.map(({ purchases: [last] }) => last)
				.reduce((a, b) => (b.receipt.day > a.receipt.day ? b : a)),
			offers: [...own].sort(
				(a, b) =>
					Number(a.isOld) - Number(b.isOld) ||
					(worth(a) || Number.POSITIVE_INFINITY) -
						(worth(b) || Number.POSITIVE_INFINITY),
			),
		}))
		.sort((a, b) => b.last.receipt.day - a.last.receipt.day);
}

/* ---------- In the store ---------- */

/** What is in front of you. */
export interface Found {
	cents: number;
	/** Grams, millilitres or pieces, or null for a kilo or litre of it loose. */
	size: number | null;
}

export interface Verdict {
	/** The lowest price known for the same size, or for any. */
	known: Offer;
	isSameSize: boolean;
	/** 0.2 is a fifth dearer than `known`. */
	by: number;
	/** What that comes to for the amount in front of you, in cents. */
	gap: number;
	/** Nothing known is cheaper, whatever its size. */
	isLowest: boolean;
	/** Another size that is clearly cheaper for what it holds. */
	better: { offer: Offer; less: number } | null;
}

const lowest = (
	offers: readonly Offer[],
	worth: (offer: Offer) => number,
): Offer => offers.reduce((a, b) => (worth(b) < worth(a) ? b : a));

/** Whether a price can be checked at all against what is known. */
export const canCheck = ({ isUnsure, isMixed, isRated, counted }: Answer) =>
	!isUnsure &&
	(isRated || (!isMixed && counted.every(({ article }) => !article.size)));

/**
 * Is this price good? Against the same size first, else by the litre or kilo.
 * Null until there is something to compare.
 */
export function checkPrice(
	{ counted, isRated }: Answer,
	{ cents, size }: Found,
): Verdict | null {
	if (cents <= 0) return null;
	if (!isRated) {
		const known = lowest(counted, ({ price }) => price);
		return {
			known,
			isSameSize: true,
			by: cents / known.price - 1,
			gap: Math.abs(cents - known.price),
			isLowest: cents <= known.price,
			better: null,
		};
	}
	if (size === 0) return null;
	const { unit } = counted[0].article;
	const here = rateOf({ isLoose: size === null, size, unit }, cents);
	const same = counted.filter(({ article }) =>
		size === null
			? article.isLoose
			: article.size !== null && Math.abs(article.size - size) < 1,
	);
	const rated = ({ rate }: Offer) => rate;
	const known = lowest(same.length > 0 ? same : counted, rated);
	const best = lowest(counted, rated);
	const gap = Math.abs(known.rate - here);
	const isBetter =
		best !== known &&
		best.rate <= here * (1 - CLEARLY) &&
		best.rate < known.rate * 0.97;
	return {
		known,
		isSameSize: same.length > 0,
		by: here / known.rate - 1,
		gap: Math.round(
			size === null ? gap : (gap * size) / (unit === "piece" ? 12 : 1000),
		),
		isLowest: here <= best.rate * 1.005,
		better: isBetter ? { offer: best, less: 1 - best.rate / here } : null,
	};
}
