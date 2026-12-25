/**
 * "Compare stores" on `/prices`: where the same kind of product costs least per
 * kg, per litre or per piece.
 *
 * Kept apart from `buildPriceHistory`, which follows one printed product
 * through the months. This lines up different products of one product type, in
 * different pack sizes, and one purchase in each of two stores is enough.
 *
 * What makes a comparison fair:
 *
 * - Each store stands for its latest regular price, dated. An offer stands in
 *   only where a store has no other price, is marked, and is never the
 *   cheapest: it's gone by the next visit.
 * - Loyalty-card discounts are left out, as on the rest of the page, and
 *   mentioned where the card would change the answer.
 * - One measure per comparison. A kg isn't a litre or a piece, and a drained
 *   weight isn't a gross one.
 * - A pack with no known size has no price per measure, so it isn't compared.
 *   Those are listed instead, since typing the size is what fixes it.
 * - Prices are ranked before they're rounded. Tea bags at 1.4 and 1.5 cents
 *   would both round to €0.01, so those are quoted per 100 pieces.
 */

import { describeCount, formatCurrency, formatReceiptDate } from "~/lib/format";
import {
	type AmountBought,
	amountOf,
	measureLabel,
	packSizeFrom,
} from "~/lib/pack-size";
import {
	isOffer,
	NOT_FOOD_ID,
	openDiscountCents,
	type PriceHistoryPurchase,
	unitPriceCentsOf,
	withPrintedPrices,
} from "~/lib/price-history";
import { BASE_UNITS_PER, type PackSize } from "~/lib/product-name";
import { isMeasuredUnit } from "~/lib/reconciliation";
import { chainKeyOf, chainOf } from "~/lib/store-chain";

/** One store's line in an opened comparison. */
export interface StorePriceRow {
	storeName: string;
	/** The name on the receipt. */
	printedName: string;
	/** "500 ml", "2 × 250 g", "0.410 kg". */
	sizeText: string;
	/** What all of it cost, before any loyalty-card discount. */
	paidText: string;
	/** The same with the card, or `null` when there was no card discount. */
	cardPaidText: string | null;
	dateText: string;
	/** Per the comparison's `unitLabel`. */
	priceText: string;
	offer: boolean;
	/** Whether this is the regular price the closed row quotes. */
	leads: boolean;
}

export interface StoreComparison {
	key: string;
	title: string;
	/** "Cheapest at MERCADONA", or what there is instead. */
	headline: string;
	/** "15% less than CELEIRO", or `null` with nothing dearer to set it against. */
	lead: string | null;
	/** What to know beside the headline: an offer, an old price, a card price that beats it. */
	notes: string[];
	/** The cheapest regular price, or the lowest offer where there is no other. */
	priceText: string;
	/** "per l", "per kg drained". */
	unitLabel: string;
	/** Cheapest first, offers last. */
	stores: StorePriceRow[];
	/** Sentences on the stores that sold it but can't be lined up. */
	leftOut: string[];
}

/** A product bought in several stores that a missing size keeps from being compared. */
export interface MissingSize {
	key: string;
	title: string;
	/** "No size at LIDL or MERCADONA". */
	note: string;
	/** The latest receipt with a size to add. */
	receiptId: string;
}

export interface StoreComparisons {
	comparisons: StoreComparison[];
	missingSizes: MissingSize[];
	/** "4 more products can't be compared because a size is missing", or `null` when there are none. */
	missingSizesText: string | null;
}

/** A regular price older than this is pointed out before the row is opened. */
const OLD_PRICE_MONTHS = 3;

/**
 * Until this day the review form could save an item sold by weight, whose
 * receipt printed none, as exactly 1 kg. On a receipt from before it nothing
 * tells that from a real 1.000 kg, which is rare, so neither is compared.
 */
const ONE_KG_TRUSTED_FROM = Date.UTC(2026, 11, 26);

const mayBeInvented = (p: PriceHistoryPurchase) =>
	isMeasuredUnit(p.unit) &&
	p.quantity === 1 &&
	p.transactionDate.getTime() < ONE_KG_TRUSTED_FROM;

/** A purchase whose amount is known, priced per kg, per litre or per piece. */
interface PricedPurchase {
	purchase: PriceHistoryPurchase;
	size: PackSize | null;
	/** "per l": the measure, and what tells two measures apart. */
	unitLabel: string;
	/** Cents per measure before any loyalty-card discount: a ratio, not rounded. */
	rate: number;
	/** With it, or `null` when there was none. */
	cardRate: number | null;
	offer: boolean;
}

/** One store's purchases of one product type. */
interface StoreLines {
	storeName: string;
	priced: PricedPurchase[];
	/** Packs with no size on the receipt, in the name or typed. */
	unsized: PriceHistoryPurchase[];
	/** Multipacks whose quantity may count single bottles (`mayCountSingles`). */
	unclear: PriceHistoryPurchase[];
}

/** What the line cost without the card, which anyone walking in would pay. */
const paidCents = (p: PriceHistoryPurchase) =>
	p.grossPriceCents - openDiscountCents(p);

const time = (p: PriceHistoryPurchase) => p.transactionDate.getTime();

/**
 * Newest first, and one fixed order within a day: the rows arrive in whatever
 * order the database reads them, and the page has to say the same each time.
 */
const latestFirst = (a: PriceHistoryPurchase, b: PriceHistoryPurchase) =>
	time(b) - time(a) ||
	a.receiptId.localeCompare(b.receiptId) ||
	a.productId.localeCompare(b.productId) ||
	paidCents(a) - paidCents(b) ||
	a.quantity - b.quantity ||
	b.discountCents - a.discountCents;

const LISTS = {
	and: new Intl.ListFormat("en-GB", { type: "conjunction" }),
	or: new Intl.ListFormat("en-GB", { type: "disjunction" }),
};

/** "A", "A and B", "A, B and C". */
const listNames = (names: Iterable<string>, joiner: keyof typeof LISTS) =>
	LISTS[joiner].format(names);

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const key = keyOf(item);
		const group = groups.get(key);
		if (group) group.push(item);
		else groups.set(key, [item]);
	}
	return groups;
}

function withPrice(
	purchase: PriceHistoryPurchase,
	size: PackSize | null,
	amount: AmountBought,
): PricedPurchase {
	const rateOf = (cents: number) =>
		(cents * BASE_UNITS_PER[amount.per]) / amount.totalInBaseUnit;
	return {
		purchase,
		size,
		unitLabel: measureLabel(amount),
		// By weight, the price per kg on the receipt beats one divided back out
		// of a rounded total.
		rate: isMeasuredUnit(purchase.unit)
			? unitPriceCentsOf(purchase)
			: rateOf(paidCents(purchase)),
		cardRate:
			purchase.loyaltyDiscountCents > 0
				? rateOf(purchase.grossPriceCents - purchase.discountCents)
				: null,
		offer: isOffer(purchase),
	};
}

function storeLines(purchases: PriceHistoryPurchase[]): StoreLines {
	const [first] = purchases;
	const lines: StoreLines = {
		storeName: chainOf(first.storeName, first.storeAddress),
		priced: [],
		unsized: [],
		unclear: [],
	};
	const byProduct = groupBy(purchases, (p) => `${p.productId}:${p.unit}`);
	for (const purchase of [...byProduct.values()].flatMap(withPrintedPrices)) {
		const size = isMeasuredUnit(purchase.unit)
			? null
			: packSizeFrom(purchase.productName, purchase.packSize);
		const amount = amountOf(purchase, size);
		if (amount !== null) lines.priced.push(withPrice(purchase, size, amount));
		else if (size === null) lines.unsized.push(purchase);
		// The size is there, so asking for one wouldn't help.
		else lines.unclear.push(purchase);
	}
	return lines;
}

/** A store's latest regular price, or its latest offer. Of two on one day, the lower. */
function quoted(lines: PricedPurchase[]): PricedPurchase {
	const regular = lines.filter((line) => !line.offer);
	const [latest] = [...(regular.length > 0 ? regular : lines)].sort(
		(a, b) => time(b.purchase) - time(a.purchase) || a.rate - b.rate,
	);
	return latest;
}

/** The stores one measure can compare, each with the price it stands for. */
interface Lineup {
	/** The measure, as in `PricedPurchase`. */
	unitLabel: string;
	stores: { storeName: string; price: PricedPurchase }[];
}

/** The measure that compares the most stores, regular prices first; `null` when none compares two. */
function bestLineup(stores: StoreLines[]): Lineup | null {
	const unitLabels = new Set(
		stores.flatMap((store) => store.priced.map((line) => line.unitLabel)),
	);
	const lineups = [...unitLabels].map((unitLabel): Lineup => {
		const inMeasure = stores.map(({ storeName, priced }) => ({
			storeName,
			lines: priced.filter((line) => line.unitLabel === unitLabel),
		}));
		return {
			unitLabel,
			stores: inMeasure
				.filter(({ lines }) => lines.length > 0)
				.map(({ storeName, lines }) => ({ storeName, price: quoted(lines) })),
		};
	});
	const regularCount = (lineup: Lineup) =>
		lineup.stores.filter(({ price }) => !price.offer).length;
	const [best] = lineups
		.filter((lineup) => lineup.stores.length >= 2)
		.sort(
			(a, b) =>
				regularCount(b) - regularCount(a) ||
				b.stores.length - a.stores.length ||
				a.unitLabel.localeCompare(b.unitLabel),
		);
	return best ?? null;
}

/**
 * How a lineup's prices are written: per measure, or per 100 pieces when one is
 * so cheap that whole cents would hide the difference. Two stores have the same
 * price when it's written the same.
 */
interface Scale {
	unitLabel: string;
	cents: (rate: number) => number;
}

/** Below this many cents a piece, rounding to a cent is off by 5% or more. */
const FEW_CENTS = 10;

function scaleOf({ unitLabel, stores }: Lineup): Scale {
	const perHundred =
		unitLabel === measureLabel({ per: "piece", drained: false }) &&
		stores.some(({ price }) => price.rate < FEW_CENTS);
	return perHundred
		? { unitLabel: "per 100 pieces", cents: (rate) => Math.round(rate * 100) }
		: { unitLabel, cents: Math.round };
}

/** "15%", or "<1%" for a difference too small to round to one. */
function percentLess(lower: number, higher: number): string {
	const percent = Math.round((1 - lower / higher) * 100);
	return percent === 0 ? "<1%" : `${percent}%`;
}

interface Verdict {
	headline: string;
	lead: string | null;
	/** Set when a store has no regular price to compare. */
	offerNote: string | null;
	/** The stores the sentences name for their price. */
	named: Lineup["stores"];
	/** Whether a store is cheaper than another at a regular price. */
	decided: boolean;
}

/** `ranked` is cheapest first, with the offers after the regular prices. */
function verdict(ranked: Lineup["stores"], scale: Scale): Verdict {
	const regular = ranked.filter(({ price }) => !price.offer);
	const names = (of: Lineup["stores"]) => of.map((store) => store.storeName);
	const undecided = { lead: null, offerNote: null, decided: false };
	if (regular.length === 0) {
		return { ...undecided, headline: "Only offer prices so far", named: [] };
	}
	if (regular.length === 1) {
		const offers = names(ranked.filter(({ price }) => price.offer));
		const at = listNames(offers, "and");
		return {
			...undecided,
			headline: `Regular price at ${regular[0].storeName}`,
			offerNote:
				offers.length === 1
					? `Only an offer price at ${at} so far`
					: `Only offer prices at ${at} so far`,
			named: regular,
		};
	}
	const [cheapest] = regular;
	const samePriceAs = (store: Lineup["stores"][number]) =>
		regular.filter(
			({ price }) => scale.cents(price.rate) === scale.cents(store.price.rate),
		);
	const first = samePriceAs(cheapest);
	const next = regular.find((store) => !first.includes(store));
	const firstNames = listNames(names(first), "and");
	if (next === undefined) {
		return {
			...undecided,
			headline: `Same price at ${firstNames}`,
			named: first,
		};
	}
	const second = samePriceAs(next);
	return {
		headline: `Cheapest at ${firstNames}`,
		lead: `${percentLess(cheapest.price.rate, next.price.rate)} less than ${listNames(names(second), "and")}`,
		offerNote: null,
		named: [...first, ...second],
		decided: true,
	};
}

/** "March", or "March 2025" in another year. */
function monthName(date: Date, now: Date): string {
	return formatReceiptDate(date, {
		weekday: undefined,
		day: undefined,
		month: "long",
		year:
			date.getUTCFullYear() === now.getUTCFullYear() ? undefined : "numeric",
	});
}

/** Says when a price the headline rests on was last paid, if that's a while ago. */
function oldPriceNote(named: Lineup["stores"], now: Date): string | null {
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth() - OLD_PRICE_MONTHS;
	// Three months before 31 May is the last day of February, not 3 March.
	const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	const cutoff = Date.UTC(year, month, Math.min(now.getUTCDate(), lastDay));
	const old = named
		.filter(({ price }) => time(price.purchase) < cutoff)
		.sort((a, b) => time(a.price.purchase) - time(b.price.purchase));
	if (old.length === 0) return null;
	const months = new Set(
		old.map(({ price }) => monthName(price.purchase.transactionDate, now)),
	);
	const from = listNames(months, "and");
	return old.length === 1
		? `${old[0].storeName} price from ${from}`
		: `Prices from ${from}`;
}

/** Names the store a loyalty card makes the cheapest, when it isn't already. */
function cardNote(stores: Lineup["stores"], scale: Scale): string | null {
	const regular = stores.filter(({ price }) => !price.offer);
	if (regular.length < 2) return null;
	const withoutCard = ({ price }: Lineup["stores"][number]) =>
		scale.cents(price.rate);
	const withCard = ({ price }: Lineup["stores"][number]) =>
		scale.cents(price.cardRate ?? price.rate);
	const lowest = Math.min(...regular.map(withoutCard));
	const lowestWithCard = Math.min(...regular.map(withCard));
	const winners = regular.filter((store) => withCard(store) === lowestWithCard);
	const changes = regular.some(
		(store) => withoutCard(store) === lowest && !winners.includes(store),
	);
	if (!changes) return null;
	const names = winners.map((store) => store.storeName);
	return `With your card: ${listNames(names, "and")}, ${formatCurrency(lowestWithCard)}`;
}

function sizeText({ purchase, size }: PricedPurchase): string {
	if (size === null) return `${purchase.quantity.toFixed(3)} ${purchase.unit}`;
	return purchase.quantity === 1
		? size.label
		: `${purchase.quantity} × ${size.label}`;
}

/** Accounts for the stores that sold it and aren't among the ones compared. */
function leftOutNotes(stores: StoreLines[], lineup: Lineup): string[] {
	const compared = new Set(lineup.stores.map((store) => store.storeName));
	const others = stores.filter((store) => !compared.has(store.storeName));
	const unpriced = others.filter((store) => store.priced.length === 0);
	const unsized = unpriced.filter((store) => store.unsized.length > 0);
	const unclear = unpriced.filter((store) => store.unsized.length === 0);
	/** "Also bought at ALDI, but that receipt gives", or "those receipts give". */
	const alsoAt = (
		group: StoreLines[],
		purchases: PriceHistoryPurchase[],
		one: string,
		several: string,
	) => {
		const names = group.map((store) => store.storeName);
		const receipts = new Set(purchases.map((p) => p.receiptId));
		return `Also bought at ${listNames(names, "and")}, but ${receipts.size === 1 ? `that receipt ${one}` : `those receipts ${several}`}`;
	};
	return [
		...others
			.filter((store) => store.priced.length > 0)
			.map(
				(store) =>
					`Also bought at ${store.storeName}, where the price is ${quoted(store.priced).unitLabel}.`,
			),
		...(unsized.length > 0
			? [
					`${alsoAt(
						unsized,
						unsized.flatMap((store) => store.unsized),
						"gives",
						"give",
					)} no size.`,
				]
			: []),
		...(unclear.length > 0
			? [
					`${alsoAt(
						unclear,
						unclear.flatMap((store) => store.unclear),
						"doesn't",
						"don't",
					)} say whether it was packs or single items.`,
				]
			: []),
	];
}

function buildComparison(
	key: string,
	title: string,
	stores: StoreLines[],
	lineup: Lineup,
	now: Date,
): { comparison: StoreComparison; decided: boolean } {
	const scale = scaleOf(lineup);
	const ranked = [...lineup.stores].sort(
		(a, b) =>
			Number(a.price.offer) - Number(b.price.offer) ||
			scale.cents(a.price.rate) - scale.cents(b.price.rate) ||
			a.storeName.localeCompare(b.storeName),
	);
	const { headline, lead, offerNote, named, decided } = verdict(ranked, scale);
	const lowestCents = scale.cents(ranked[0].price.rate);
	const comparison: StoreComparison = {
		key,
		title,
		headline,
		lead,
		notes: [
			offerNote,
			oldPriceNote(named, now),
			cardNote(ranked, scale),
		].filter((note) => note !== null),
		priceText: formatCurrency(lowestCents),
		unitLabel: scale.unitLabel,
		stores: ranked.map(({ storeName, price }) => {
			const { purchase } = price;
			const cents = scale.cents(price.rate);
			return {
				storeName,
				printedName: purchase.productName,
				sizeText: sizeText(price),
				paidText: formatCurrency(paidCents(purchase)),
				cardPaidText:
					purchase.loyaltyDiscountCents > 0
						? formatCurrency(purchase.grossPriceCents - purchase.discountCents)
						: null,
				dateText: formatReceiptDate(purchase.transactionDate, {
					weekday: undefined,
				}),
				priceText: formatCurrency(cents),
				offer: price.offer,
				leads: !price.offer && cents === lowestCents,
			};
		}),
		leftOut: leftOutNotes(stores, lineup),
	};
	return { comparison, decided };
}

function buildMissingSize(
	key: string,
	title: string,
	stores: StoreLines[],
): MissingSize | null {
	const missing = stores.filter(
		(store) => store.priced.length === 0 && store.unsized.length > 0,
	);
	const [latest] = missing
		.flatMap((store) => store.unsized)
		.sort((a, b) => time(b) - time(a));
	if (latest === undefined) return null;
	const names = missing.map((store) => store.storeName);
	return {
		key,
		title,
		note: `No size at ${listNames(names, "or")}`,
		receiptId: latest.receiptId,
	};
}

/**
 * Every product type bought in two or more stores, most spent first. Ones
 * where no store comes out cheaper follow, since there's nothing to act on.
 */
export function buildStoreComparisons(
	purchases: PriceHistoryPurchase[],
	now: Date,
): StoreComparisons {
	const usable = purchases
		.filter(
			(p) =>
				p.subcategoryId !== NOT_FOOD_ID &&
				paidCents(p) > 0 &&
				!mayBeInvented(p),
		)
		.sort(latestFirst);
	// One product type is one name in one subcategory: canned tuna isn't fresh.
	const byType = groupBy(
		usable,
		(p) => `${p.subcategoryId}:${p.productTypeName}`,
	);
	const types = [...byType.entries()]
		.map(([key, lines]) => ({
			key,
			title: lines[0].productTypeName || lines[0].productName,
			stores: [
				...groupBy(lines, (p) =>
					chainKeyOf(p.storeName, p.storeAddress),
				).values(),
			]
				.map(storeLines)
				.sort((a, b) => a.storeName.localeCompare(b.storeName)),
			spentCents: lines.reduce(
				(sum, p) => sum + p.grossPriceCents - p.discountCents,
				0,
			),
		}))
		.filter(({ stores }) => stores.length >= 2)
		.sort(
			(a, b) => b.spentCents - a.spentCents || a.title.localeCompare(b.title),
		);

	const decided: StoreComparison[] = [];
	const undecided: StoreComparison[] = [];
	const missingSizes: MissingSize[] = [];
	for (const { key, title, stores } of types) {
		const lineup = bestLineup(stores);
		if (lineup !== null) {
			const built = buildComparison(key, title, stores, lineup, now);
			(built.decided ? decided : undecided).push(built.comparison);
			continue;
		}
		const missing = buildMissingSize(key, title, stores);
		if (missing !== null) missingSizes.push(missing);
	}
	const comparisons = [...decided, ...undecided];
	const count = describeCount(
		missingSizes.length,
		comparisons.length > 0 ? "more product" : "product",
	);
	return {
		comparisons,
		missingSizes,
		missingSizesText:
			missingSizes.length > 0
				? `${count} can't be compared because a size is missing`
				: null,
	};
}
