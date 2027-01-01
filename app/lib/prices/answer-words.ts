import { describeCount } from "~/lib/format";
import { dotted } from "~/lib/insights/amounts";
import {
	type Answer,
	answerFor,
	type Found,
	type Offer,
	type PackSize,
	packKey,
	type Verdict,
} from "~/lib/prices/answer";
import {
	between,
	CLEARLY,
	cents,
	dayText,
	PER_TEXT,
	percent,
	sizeText,
	unbroken,
} from "~/lib/prices/rates";
import type { Article, PriceBook, Purchase } from "~/lib/prices/types";

/** An answer in words, as the page and a screen reader get it. */

const joined = (...parts: (string | false | undefined)[]): string =>
	parts.filter(Boolean).join(", ");

/** "400 ml", "Loose", or nothing when no receipt says. */
const offerSize = ({ article: { isLoose, size, unit } }: Offer): string =>
	isLoose ? "Loose" : size ? unbroken(sizeText(size, unit)) : "";

export const packSize = ({ size, unit }: PackSize): string =>
	size === null ? "Loose" : unbroken(sizeText(size, unit));

/** "5.80/l" */
const rateText = ({ rate, per }: { rate: number; per: Offer["per"] }) =>
	per && rate > 0 ? `${cents(rate)}${PER_TEXT[per].short}` : "";

/** "3.79–6.36" and what that is for: "a litre", "for 400 ml", "each". */
export function priceRange(answer: Answer): { range: string; unit: string } {
	const { packs, counted } = answer;
	const range = (list: readonly number[]) =>
		between(Math.min(...list), Math.max(...list));
	if (packs.length > 1) {
		return {
			range: range(counted.map(({ rate }) => rate)),
			unit: PER_TEXT[packs[0].per].long,
		};
	}
	const inPacks = counted.filter(({ article }) => !article.isLoose);
	if (inPacks.length === 0) {
		return {
			range: range(counted.map(({ price }) => price)),
			unit: PER_TEXT[counted[0].per ?? "kg"].long,
		};
	}
	const [first] = inPacks;
	const size = packs.length === 1 && !first.isUnsure ? offerSize(first) : "";
	return {
		range: range(inPacks.map(({ price }) => price)),
		unit: size ? `for ${size}` : "each",
	};
}

/** What the price is given for in a list: "/l", or nothing for a pack. */
export function shortUnit(answer: Answer): string {
	const { packs, counted } = answer;
	const isPerMeasure =
		packs.length > 1 || counted.every(({ article }) => article.isLoose);
	const { per } = counted[0];
	return isPerMeasure && per ? PER_TEXT[per].short : "";
}

/** One sentence on where to buy it, with the store's name set apart. */
export function whereText(answer: Answer): {
	before: string;
	store?: string;
	after?: string;
} {
	const { stores, storesCounted, best, packs } = answer;
	if (stores.length === 1) {
		return {
			before: "Only bought at",
			store: stores[0].store,
			after: answer.isOld ? ", over a year ago" : undefined,
		};
	}
	if (answer.isMixed) {
		return best?.per && storesCounted > 1
			? {
					before: `Least per ${PER_TEXT[best.per].bare} at`,
					store: best.article.store,
					after: ", but the brands may differ",
				}
			: { before: "Different brands or kinds, so they aren’t compared" };
	}
	if (answer.isUnsure) {
		return {
			before: "The weight isn’t on the receipts, so stores can’t be compared",
		};
	}
	if (!best) {
		return {
			before: "The size isn’t on the receipts, so stores can’t be compared",
		};
	}
	if (answer.isClear) {
		return {
			before: "Cheapest at",
			store: best.article.store,
			after:
				packs.length < 2
					? undefined
					: best.article.isLoose
						? ", loose"
						: `, in the ${offerSize(best)} pack`,
		};
	}
	if (storesCounted < 2) return { before: "Other stores don’t print the size" };
	return {
		before: `About the same in ${storesCounted === 2 ? "both" : `all ${storesCounted}`} stores`,
	};
}

/* ---------- On the shelf ---------- */

export interface PackText {
	key: string;
	size: string;
	price: string;
	rate: string;
	says: string;
}

export function packText(pack: PackSize): PackText {
	const size = packSize(pack);
	const price = between(pack.low, pack.high);
	return {
		key: pack.key,
		size,
		price,
		rate: rateText(pack),
		says: joined(
			size,
			price,
			`from ${cents(pack.rate)} ${PER_TEXT[pack.per].long}`,
		),
	};
}

/* ---------- The stores ---------- */

export interface OfferText {
	size: string;
	/** What the receipt calls it, where there are different brands. */
	printed: string;
	day: string;
	rate: string;
	price: string;
	isBest: boolean;
	/** Another pack than the one held. */
	isFaded: boolean;
}

export interface StoreText {
	store: string;
	rank: number;
	/** "14 Copper Lane, 12 Dec" */
	place: string;
	address: string | null;
	offers: OfferText[];
	/** It doesn't have the pack that is held. */
	isFaded: boolean;
}

const isHeld = (held: string | null) => (offer: Offer) =>
	held === null || (!offer.isUnsure && packKey(offer) === held);

/** Every store in its place, with what isn't the pack in hand faded. */
export function storeTexts(
	answer: Answer,
	held: string | null,
	today: number,
): StoreText[] {
	const best =
		held === null ? answer.isClear && answer.best : bestOf(answer, held);
	return answer.stores.map(({ store, rank, last, offers }) => {
		const { address, day } = last.receipt;
		const texts = offers.map((offer) => ({
			...offerText(answer, offer, offers, today, day),
			isBest: offer === best,
			isFaded: !isHeld(held)(offer),
		}));
		return {
			store,
			rank,
			address,
			place: joined(address ?? "", unbroken(dayText(day, today))),
			offers: texts,
			isFaded: texts.every(({ isFaded }) => isFaded),
		};
	});
}

/** The cheapest of one pack, where it is clearly cheaper than elsewhere. */
function bestOf({ counted, isMixed }: Answer, held: string): Offer | null {
	const [first, ...others] = counted
		.filter(isHeld(held))
		.sort((a, b) => a.price - b.price);
	const next = others.find(
		({ article }) => article.store !== first.article.store,
	);
	return !isMixed && next && first.price <= next.price * (1 - CLEARLY)
		? first
		: null;
}

function offerText(
	answer: Answer,
	offer: Offer,
	beside: readonly Offer[],
	today: number,
	storeDay: number,
): Omit<OfferText, "isBest" | "isFaded"> {
	const { article, purchases, isUnsure } = offer;
	const { day } = purchases[0].receipt;
	const loose = beside.filter((other) => other.article.isLoose).length;
	const isNamed = answer.isMixed || (article.isLoose && loose > 1);
	const size = isUnsure
		? "No weight printed"
		: article.isLoose && answer.packs.length < 2
			? "A kilo"
			: offerSize(offer) || "No size printed";
	return {
		size:
			article.isLoose && article.unit === "ml"
				? size.replace("kilo", "litre")
				: size,
		printed: isNamed ? article.printed : "",
		day: day === storeDay ? "" : unbroken(dayText(day, today)),
		// Loose, it is the price itself.
		rate: article.isLoose && answer.packs.length < 2 ? "" : rateText(offer),
		price: cents(offer.price),
	};
}

/** "4 stores, cheapest first", "400 ml in 2 stores". */
export function storesTitle(
	answer: Answer,
	held: PackSize | undefined,
	count: number,
): string {
	const stores = describeCount(count, "store");
	if (held) return `${packSize(held)} in ${stores}`;
	return count > 1 && answer.isRated ? `${stores}, cheapest first` : stores;
}

/* ---------- The receipts behind it ---------- */

export interface BoughtText {
	receiptId: string;
	day: string;
	detail: string;
	price: string;
}

interface BoughtOffer {
	offer: Offer;
	purchase: Purchase;
}

const boughtIn = (answer: Answer, held: string | null): BoughtOffer[] =>
	answer.stores
		.flatMap(({ offers }) => offers)
		.filter(isHeld(held))
		.flatMap((offer) =>
			offer.purchases.map((purchase) => ({ offer, purchase })),
		)
		.sort((a, b) => b.purchase.receipt.day - a.purchase.receipt.day);

export const receiptCount = (answer: Answer, held: string | null): number =>
	new Set(boughtIn(answer, held).map(({ purchase }) => purchase.receipt.id))
		.size;

/** Every time it was bought, the latest first, at what was paid. */
export const boughtTexts = (
	answer: Answer,
	held: string | null,
	today: number,
): BoughtText[] =>
	boughtIn(answer, held).map(({ offer, purchase }) => {
		const { article, per } = offer;
		const { receipt, paid, full, isOffer, weight } = purchase;
		const size = article.isLoose
			? unbroken(sizeText(weight, article.unit))
			: offerSize(offer);
		return {
			receiptId: receipt.id,
			day: dayText(receipt.day, today),
			detail: dotted(
				receipt.store,
				answer.isMixed && !article.isLoose ? article.printed : "",
				size,
				isOffer && paid < full ? `offer, full price ${cents(full)}` : "",
			),
			price: `${cents(paid)}${article.isLoose ? PER_TEXT[per ?? "kg"].short : ""}`,
		};
	});

/* ---------- Price here ---------- */

/** The size to start from: the one held, or the one bought most. */
export function usualSize(answer: Answer, held: PackSize | undefined): string {
	if (!answer.isRated) return "";
	const [often] = [...answer.counted].sort(
		(a, b) => b.purchases.length - a.purchases.length,
	);
	const { size, unit } = held ?? often.article;
	return size === null
		? unit === "ml"
			? "1 l"
			: "1 kg"
		: sizeText(size, unit);
}

/** "1,79" and "€1.79" are 179. */
export function readCents(text: string): number {
	const [number] = /\d+(?:[.,]\d+)?|[.,]\d+/.exec(text) ?? [""];
	return Math.round(Number(number.replace(",", ".")) * 100) || 0;
}

const AMOUNT = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)?/i;
const TIMES = { kg: 1000, l: 1000, cl: 10, g: 1, ml: 1 } as const;
/** Nobody types 1.5 for a gram and a half. */
const MOST_IN_KILOS = 10;

/** "400 ml", "0,4 l", "400" and "12" eggs, in grams, millilitres or pieces. */
export function readSize(text: string, unit: Article["unit"]): number {
	const [, digits = "0", measure] = AMOUNT.exec(text) ?? [];
	const number = Number(digits.replace(",", "."));
	if (unit === "piece") return Math.round(number);
	const named = measure?.toLowerCase() as keyof typeof TIMES | undefined;
	const times = named ? TIMES[named] : number <= MOST_IN_KILOS ? 1000 : 1;
	return Math.round(number * times);
}

/** What the two fields hold, as the check reads it. */
export function readFound(
	answer: Answer,
	price: string,
	sizeTyped: string,
	held?: PackSize,
): Found {
	const [{ article }] = answer.counted;
	const size = readSize(sizeTyped, article.unit);
	// A kilo of something that is also sold loose is the price on its sign,
	// unless it comes in bags of a kilo.
	const has = (fits: (own: Article) => boolean) =>
		answer.counted.some((offer) => fits(offer.article));
	const isLoose =
		size === 1000 &&
		has((own) => own.isLoose) &&
		(held?.size === null || !has((own) => own.size === 1000));
	return { cents: readCents(price), size: isLoose ? null : size };
}

export interface VerdictText {
	tone: "lower" | "same" | "higher";
	/** "+22%", "=" */
	sign: string;
	title: string;
	text: string;
	/** Another size that is cheaper for what it holds. */
	more: string;
}

export function verdictText(
	answer: Answer,
	{ known, isSameSize, by, gap, isLowest, better }: Verdict,
	{ size }: Found,
	today: number,
): VerdictText {
	const per = known.per ? PER_TEXT[known.per] : null;
	const isLoose = answer.isRated && size === null;
	const store = unbroken(known.article.store);
	const day = unbroken(dayText(known.purchases[0].receipt.day, today));
	const each = isLoose && per ? per.short : "";
	const isSame = gap === 0;
	const ofSize = isLoose
		? " loose"
		: size && answer.isRated
			? ` ${unbroken(sizeText(size, known.article.unit))}`
			: "";
	const knownPrice =
		isSameSize || !per
			? `${cents(known.price)}${each}`
			: `${cents(known.rate)}${per.short}`;
	const title = isSame
		? `Same as the cheapest${isLowest ? "" : ofSize}`
		: by > 0
			? `${cents(gap)}${each} cheaper elsewhere`
			: isLowest
				? "Cheapest yet"
				: `Cheapest${ofSize} yet`;
	const text =
		isSame || by > 0
			? `${knownPrice} at ${store}, ${day}`
			: `${cents(gap)}${each} less than ${isSameSize ? "" : "the same amount "}at ${store}`;
	return {
		tone: isSame ? "same" : by > 0 ? "higher" : "lower",
		sign: isSame ? "=" : `${by > 0 ? "+" : "−"}${percent(by)}`,
		title,
		text,
		more:
			better && per
				? `Per ${per.bare}, ${better.offer.article.isLoose ? "loose" : `the ${offerSize(better.offer)} pack`} at ${unbroken(better.offer.article.store)} costs ${percent(better.less)} less`
				: "",
	};
}

/* ---------- One row of a list ---------- */

export interface RowText {
	name: string;
	detail: string;
	price: string;
	unit: string;
}

/** What a search found: its range, and where it costs least. */
export function foundRow(
	book: PriceBook,
	thing: Answer["thing"],
	articles: readonly Article[],
): RowText {
	const answer = answerFor(book, thing, articles);
	const [first] = answer.stores;
	return {
		name: thing.name,
		detail:
			answer.stores.length === 1
				? joined(
						first.store,
						unbroken(dayText(first.last.receipt.day, book.today)),
					)
				: answer.isClear && answer.best
					? `Cheapest at ${answer.best.article.store}`
					: describeCount(answer.stores.length, "store"),
		price: priceRange(answer).range,
		unit: shortUnit(answer),
	};
}

/** In the price list: what it cost the last time. */
export function latestRow(
	{ today }: PriceBook,
	thing: Answer["thing"],
): RowText {
	const [article] = thing.articles;
	const { receipt, full } = article.purchases[article.purchases.length - 1];
	return {
		name: thing.name,
		detail: joined(receipt.store, unbroken(dayText(receipt.day, today))),
		price: cents(full),
		unit: article.isLoose ? (article.unit === "ml" ? "/l" : "/kg") : "",
	};
}
