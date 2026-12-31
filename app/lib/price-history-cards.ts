/**
 * `/prices`'s cards, built from `buildPriceHistory`'s output: every figure,
 * sentence and chart coordinate the page prints, so the route and the chart
 * component only lay them out. Pure and separately tested, like
 * `period-comparison.ts` is for "Monthly spending".
 *
 * Each card's month axis is its own: from the first month a drawn store
 * bought the product to the last. A month inside that span with no purchase
 * still takes its place, so a gap keeps its real width; months before or
 * after it aren't drawn.
 *
 * Products fall into four groups by what their headline store's prices say
 * (`groupPriceHistories`). The page draws a section for each
 * (`buildPricesPage`); the dashboard's table (`buildPricePanel`) takes its few
 * rows from the top of the same order.
 */

import { monthKeysInRange } from "~/lib/date-range";
import {
	describeCount,
	formatCurrency,
	formatDate,
	formatWholeCurrency,
} from "~/lib/format";
import { measureLabel } from "~/lib/pack-size";
import {
	type PriceHistoryPoint,
	type PriceHistoryUnit,
	type ProductPriceHistory,
	quotedPoint,
	type StorePriceHistory,
} from "~/lib/price-history";
import { type PackSize, pricePerMeasureCents } from "~/lib/product-name";

/** Lines drawn per card: the headline store and the next two by spend. */
const MAX_CHART_STORES = 3;

/** The headline store is a circle; the others take the next shape in turn. */
export type StoreMarker = "circle" | "square" | "diamond";
const MARKERS: StoreMarker[] = ["circle", "square", "diamond"];

export interface PriceMonth {
	key: string;
	/** Under the axis — "Apr", or "Jan 26" where the axis crosses a year. */
	label: string;
	/** Thinned out on a long axis so the labels never touch. */
	showLabel: boolean;
	/** In the tooltip — "July 2026". */
	longLabel: string;
}

export interface PriceTick {
	label: string;
	/** 0 at the plot's bottom edge, 1 at its top. */
	fraction: number;
}

export interface PriceChartPoint {
	/** Index into the card's own months. */
	monthIndex: number;
	/** 0 at the plot's bottom edge, 1 at its top. */
	yFraction: number;
	offerOnly: boolean;
}

export interface PriceChartSegment {
	from: PriceChartPoint;
	to: PriceChartPoint;
	/** Dotted across months with no regular price, and always for a secondary store. */
	dotted: boolean;
}

export interface PriceChartSeries {
	storeName: string;
	marker: StoreMarker;
	/** The store the card's headline figure is about — the one coloured line. */
	headline: boolean;
	/**
	 * Packs of varying weight: a point per pack, so several can share a month,
	 * and no line. Says what a dot stands for — "one dot per pack", or "one dot
	 * per price" when packs at one price share a dot. `null` for a line.
	 */
	dotsText: string | null;
	points: PriceChartPoint[];
	segments: PriceChartSegment[];
	/** Where the store's direct label sits at the right edge — its latest point, nudged clear of the others. */
	labelFraction: number;
}

export interface PriceTooltipRow {
	storeName: string;
	marker: StoreMarker;
	headline: boolean;
	/** "€1.22 per kg", or "€2.94–€3.61 per pack" for packs of varying weight. */
	valueText: string;
	/** Every pack's price, when the range above leaves some out — for the screen-reader table. */
	eachPriceText: string | null;
	/** "3 purchases · €1.19–€1.25", "Offer price only", "You paid €0.79 with your card". */
	details: string[];
}

export interface PriceTooltip {
	monthIndex: number;
	/** "July 2026 · MERCADONA" for one store, "July 2026" when several share the month. */
	title: string;
	rows: PriceTooltipRow[];
}

/** A pack's price worked out per kg, per litre or per piece, from its size. */
export interface PriceBySize {
	/** "€3.97". */
	priceText: string;
	/** "per l", "per kg drained". */
	unitText: string;
	/** "320 ml pack", "370 g of 670 g", "pack of 12". */
	packText: string;
}

export interface PriceCard {
	productId: string;
	/** What the product is — "Olive oil". */
	title: string;
	/** The name on the receipt, or `null` when it's the same as the title. */
	printedName: string | null;
	/** Both names, for a label read out of context: two products can share a title. */
	fullName: string;
	/** The card's month axis — see `priceMonths`. */
	months: PriceMonth[];
	/** "per kg" / "per l" / "per item", or "per pack" where packs vary in weight. */
	unitLabel: string;
	/** The headline store's latest regular price, or its range where packs vary in weight. */
	priceText: string;
	/**
	 * Whether the headline store's latest purchase was on offer, and whether
	 * every one was. `priceText` is an offer price only with "always".
	 */
	offers: "always" | "latest" | null;
	/** `null` for anything with no size to work from — see `ProductPriceHistory.packSize`. */
	priceBySize: PriceBySize | null;
	/** "Up 4% at MERCADONA since May, from €1.20." */
	sentence: string;
	/**
	 * The header's figure; `null` until the headline store has two regular
	 * months, and always where packs vary in weight.
	 */
	change: { direction: "up" | "down" | "same"; text: string } | null;
	/** "14 purchases · €21.40 spent". */
	footer: string;
	ticks: PriceTick[];
	series: PriceChartSeries[];
	hasOfferOnly: boolean;
	/** Stores bought at but not drawn — past `MAX_CHART_STORES`. */
	hiddenStoreCount: number;
	tooltips: PriceTooltip[];
}

/** A panel of rows that each open into their chart. */
export interface PriceRowGroup {
	title: string;
	/** The line under the title, saying what puts a product here. */
	note: string;
	cards: PriceCard[];
}

/**
 * The page's groups, in the order it shows them and each most spent first.
 * Which one a product is in depends on its headline store alone. A row group
 * is `null` when nothing falls in it.
 */
export interface PricesPage {
	productCount: number;
	/** Drawn as full cards. */
	changed: PriceCard[];
	/** Packs of varying weight, so a different price may only be a different pack. */
	pack: PriceRowGroup | null;
	/** Fewer than two months at the regular price, or free in the first. */
	noComparison: PriceRowGroup | null;
	same: PriceRowGroup | null;
	/** "3 purchases aren't shown because their receipts don't include the weight or volume.", or `null`. */
	omittedNote: string | null;
}

const LOCALE = "en-GB";

function monthDate(monthKey: string): Date {
	const [year, month] = monthKey.split("-").map(Number);
	return new Date(year, month - 1, 1);
}

const unitLabelOf = (unit: PriceHistoryUnit) =>
	unit === "pieces" ? "per item" : `per ${unit}`;

/** Mantissas of the tick step, per power of ten — €0.10, €0.15, €0.20, €0.25 … */
const STEP_MANTISSAS = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5];

/**
 * From here a price with its cents is wider than the axis's gutter, so an axis
 * reaching this far steps and is labelled in whole euros.
 */
const WHOLE_EURO_TICKS_FROM_CENTS = 1000_00;

/**
 * Three evenly spaced ticks, the smallest step that still spans every price
 * plotted, starting from a multiple of that step at or below the cheapest.
 * A card whose prices are all equal is given room either side, so its line
 * sits mid-plot rather than on an edge.
 */
export function priceTicks(minCents: number, maxCents: number): number[] {
	const pad =
		minCents === maxCents ? Math.max(1, Math.round(maxCents * 0.05)) : 0;
	const lo = Math.max(0, minCents - pad);
	const hi = maxCents + pad;
	// No step ever spans these, so the loop below would never end.
	if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
		throw new Error(`No price axis from ${minCents} to ${maxCents}`);
	}
	for (let power = 1; ; power *= 10) {
		for (const mantissa of STEP_MANTISSAS) {
			const step = mantissa * power;
			// Whole cents only — a 1.5c step would print as a rounded, uneven scale.
			if (!Number.isInteger(step)) continue;
			const start = Math.floor(lo / step) * step;
			const top = start + 2 * step;
			if (top >= WHOLE_EURO_TICKS_FROM_CENTS && step % 100 !== 0) continue;
			if (top >= hi) return [start, start + step, top];
		}
	}
}

const monthKeysOf = (stores: StorePriceHistory[]) =>
	stores.flatMap((s) => s.points.map((p) => p.monthKey));

/** The year of the latest month any of `histories` was bought in. */
function latestYear(histories: ProductPriceHistory[]): number {
	const keys = histories.flatMap((h) => monthKeysOf(h.stores));
	return keys.length > 0
		? monthDate(keys.reduce((max, k) => (k > max ? k : max))).getFullYear()
		: new Date().getFullYear();
}

/**
 * Whether a span of months has to name its years: it crosses one, or lies
 * wholly before `pageLatestYear`.
 */
const spanNamesYears = (first: Date, last: Date, pageLatestYear: number) =>
	first.getFullYear() !== last.getFullYear() ||
	last.getFullYear() !== pageLatestYear;

/** "Apr", or "Apr 25". */
function shortMonth(date: Date, withYear: boolean): string {
	const short = formatDate(date, LOCALE, { month: "short" });
	return withYear ? `${short} ${String(date.getFullYear()).slice(2)}` : short;
}

/**
 * A card's month axis: every month from the earliest of `stores`' points to
 * the latest. Where the axis crosses a year, or lies wholly before
 * `pageLatestYear`, the first label shown in each year names it — so a
 * product last bought a year ago doesn't read as this year's. The first
 * *shown* label, not the first month: thinning counts back from the latest
 * month and can skip the first.
 */
export function priceMonths(
	stores: StorePriceHistory[],
	pageLatestYear: number,
): PriceMonth[] {
	const keys = monthKeysOf(stores);
	if (keys.length === 0) return [];
	keys.sort();
	const first = monthDate(keys[0]);
	const last = monthDate(keys[keys.length - 1]);
	const namesYears = spanNamesYears(first, last, pageLatestYear);

	const months: Date[] = [];
	for (
		const cursor = new Date(first);
		cursor <= last;
		cursor.setMonth(cursor.getMonth() + 1)
	) {
		months.push(new Date(cursor));
	}
	// Seven labels fit the narrowest card, or five when some carry a year. Past
	// a year the labels are months apart, so two in a row can carry one: four.
	const fits = namesYears ? (months.length > 12 ? 4 : 5) : 7;
	const every = Math.ceil(months.length / fits);
	let yearNamed: number | null = null;
	return months.map((date, index) => {
		const showLabel = (months.length - 1 - index) % every === 0;
		const withYear =
			namesYears && showLabel && date.getFullYear() !== yearNamed;
		if (withYear) yearNamed = date.getFullYear();
		return {
			key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
			label: shortMonth(date, withYear),
			showLabel,
			longLabel: formatDate(date, LOCALE, { month: "long", year: "numeric" }),
		};
	});
}

function solidPoints(store: StorePriceHistory): PriceHistoryPoint[] {
	return store.points.filter((p) => !p.offerOnly);
}

/** "May", or "May 2025" when it isn't the page's latest year. */
function sentenceMonth(monthKey: string, lastYear: number): string {
	const date = monthDate(monthKey);
	return formatDate(
		date,
		LOCALE,
		date.getFullYear() === lastYear
			? { month: "long" }
			: { month: "long", year: "numeric" },
	);
}

/** "€2.94–€3.61", or the one price when both ends are the same. */
const formatPriceRange = (minCents: number, maxCents: number) =>
	minCents === maxCents
		? formatCurrency(minCents)
		: `${formatCurrency(minCents)}–${formatCurrency(maxCents)}`;

/**
 * What a product's headline store says about its price. Three cases a bare
 * percentage would get wrong:
 *
 * - Packs of varying weight get their range and no percentage: a dearer pack
 *   may only be a bigger one.
 * - A move that rounds to 0% is still a move, so it reads "<1%". 0% is kept
 *   for prices that stayed the same.
 * - A price that started at zero has no percentage to give, so it says that.
 */
function headlineOf(
	store: StorePriceHistory,
	lastYear: number,
): Pick<PriceCard, "priceText" | "sentence" | "change"> {
	const { packRange, storeName: name } = store;
	if (packRange) {
		const { prices } = packRange;
		const first = prices[0].monthKey;
		const oneMonth = first === prices[prices.length - 1].monthKey;
		return {
			priceText: formatPriceRange(packRange.minCents, packRange.maxCents),
			sentence: `${describeCount(packRange.packCount, "pack")} at ${name} ${oneMonth ? "in" : "since"} ${sentenceMonth(first, lastYear)}. ${packRange.sizesDiffer ? "They were different sizes" : "The receipts don't include the weight"}, so a higher price may just be a bigger pack.`,
			change: null,
		};
	}

	const solid = solidPoints(store);
	const latest = solid[solid.length - 1];
	const first = solid[0];
	if (!latest) {
		// Only ever seen on offer: say what it cost, and that it isn't a regular price.
		const offer = store.points[store.points.length - 1];
		return {
			priceText: formatCurrency(offer.unitPriceCents),
			sentence: `Offer price at ${name}, in ${sentenceMonth(offer.monthKey, lastYear)}. No regular price yet to compare with.`,
			change: null,
		};
	}
	const priceText = formatCurrency(latest.unitPriceCents);
	const percent = store.changePercent;
	const since = sentenceMonth(first.monthKey, lastYear);
	const moved = latest.unitPriceCents - first.unitPriceCents;
	// Before the missing percentage: a price that stayed at zero has none either.
	if (solid.length > 1 && moved === 0) {
		return {
			priceText,
			sentence: `Same price at ${name} since ${since}.`,
			change: { direction: "same", text: "0%" },
		};
	}
	if (percent === null) {
		const why =
			solid.length > 1
				? `It was free in ${since}, so there's no percentage to show.`
				: "Only one month at the regular price so far, so no change yet.";
		return {
			priceText,
			sentence: `Latest price at ${name}, in ${sentenceMonth(latest.monthKey, lastYear)}. ${why}`,
			change: null,
		};
	}
	const up = percent === 0 ? moved > 0 : percent > 0;
	const size = `${Math.abs(percent)}%`;
	return {
		priceText,
		sentence: `${up ? "Up" : "Down"} ${percent === 0 ? "less than 1%" : size} at ${name} since ${since}, from ${formatCurrency(first.unitPriceCents)}.`,
		change: {
			direction: up ? "up" : "down",
			text: percent === 0 ? "<1%" : size,
		},
	};
}

/** "320 ml pack", "370 g of 670 g", "pack of 12". */
function packTextOf({ per, drained, count, label }: PackSize): string {
	if (per === "piece") return `pack of ${count}`;
	return drained ? label : `${label} pack`;
}

/** The headline price per kg, per litre or per piece, for a product whose pack size is known. */
function priceBySizeOf(history: ProductPriceHistory): PriceBySize | null {
	const { packSize, stores } = history;
	if (packSize === null) return null;
	return {
		priceText: formatCurrency(
			pricePerMeasureCents(quotedPoint(stores[0]).unitPriceCents, packSize),
		),
		unitText: measureLabel(packSize),
		packText: packTextOf(packSize),
	};
}

/**
 * Right-edge label positions: each store's latest point, pushed apart until
 * no two sit closer than `minGap` (a label's height, as a fraction of the
 * plot), then pulled back inside the plot.
 */
export function spreadLabels(fractions: number[], minGap: number): number[] {
	const order = fractions
		.map((fraction, index) => ({ fraction, index }))
		.sort((a, b) => b.fraction - a.fraction);
	const placed: number[] = [];
	for (const [i, entry] of order.entries()) {
		placed.push(
			i === 0
				? entry.fraction
				: Math.min(entry.fraction, placed[i - 1] - minGap),
		);
	}
	// Pushed off the bottom: shift the whole stack up by what overflowed.
	const overflow = Math.max(0, -placed[placed.length - 1]);
	const result = new Array<number>(fractions.length);
	for (const [i, entry] of order.entries()) {
		result[entry.index] = Math.min(1, placed[i] + overflow);
	}
	return result;
}

/**
 * The lines between a store's regular-price points: solid between
 * neighbouring months, dotted across a gap — and dotted throughout for a
 * secondary store. Offer-only points are never joined.
 */
function segmentsOf(
	points: PriceChartPoint[],
	alwaysDotted: boolean,
): PriceChartSegment[] {
	const solid = points.filter((p) => !p.offerOnly);
	return solid.slice(1).map((to, i) => ({
		from: solid[i],
		to,
		dotted: alwaysDotted || to.monthIndex - solid[i].monthIndex > 1,
	}));
}

/** A label's height over the `h-36` plot: 16px of 144. */
const LABEL_GAP = 16 / 144;

/** What the chart draws at one price in one month. */
interface PlottedPrice {
	monthKey: string;
	unitPriceCents: number;
	offerOnly: boolean;
}

/**
 * A store's points in month order: its monthly prices, or — where its packs
 * vary in weight and a monthly average would mean nothing — each pack's own.
 * Months bought only on offer keep their one hollow point either way.
 */
function plottedPrices(store: StorePriceHistory): PlottedPrice[] {
	if (!store.packRange) return store.points;
	return [
		...store.packRange.prices.map((p) => ({ ...p, offerOnly: false })),
		...store.points.filter((p) => p.offerOnly),
	].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

function dotsTextOf({ packRange }: StorePriceHistory): string | null {
	if (!packRange) return null;
	const dots = new Set(
		packRange.prices.map((p) => `${p.monthKey}:${p.unitPriceCents}`),
	);
	return dots.size === packRange.packCount
		? "one dot per pack"
		: "one dot per price";
}

function tooltipRow(
	store: StorePriceHistory,
	storeIndex: number,
	point: PriceHistoryPoint,
	unit: PriceHistoryUnit,
): PriceTooltipRow {
	const { minUnitPriceCents: min, maxUnitPriceCents: max } = point;
	const perPack = store.packRange !== null;
	const count = describeCount(point.purchaseCount, "purchase");
	const range = formatPriceRange(min, max);
	const details = [perPack || min === max ? count : `${count} · ${range}`];
	if (point.offerOnly) details.push("Offer price only");
	if (point.cardUnitPriceCents !== null) {
		const paid = formatCurrency(point.cardUnitPriceCents);
		details.push(
			perPack && point.purchaseCount > 1
				? `You paid ${paid} on average with your card`
				: `You paid ${paid} with your card`,
		);
	}
	const packPrices = perPack
		? plottedPrices(store).filter((p) => p.monthKey === point.monthKey)
		: [];
	return {
		storeName: store.storeName,
		marker: MARKERS[storeIndex],
		headline: storeIndex === 0,
		valueText: perPack
			? `${range} per pack`
			: `${formatCurrency(point.unitPriceCents)} ${unitLabelOf(unit)}`,
		eachPriceText:
			packPrices.length > 2
				? packPrices.map((p) => formatCurrency(p.unitPriceCents)).join(", ")
				: null,
		details,
	};
}

/** What a card is called: the product type, then the printed name unless it says the same. */
function titlesOf(
	history: ProductPriceHistory,
): Pick<PriceCard, "title" | "printedName"> {
	const title = history.productTypeName || history.productName;
	return {
		title,
		printedName: history.productName === title ? null : history.productName,
	};
}

/** "per kg", or "per pack" where the headline store's packs vary in weight. */
const cardUnitLabelOf = ({ stores, unit }: ProductPriceHistory) =>
	stores[0].packRange ? "per pack" : unitLabelOf(unit);

function buildCard(history: ProductPriceHistory, lastYear: number): PriceCard {
	const shown = history.stores.slice(0, MAX_CHART_STORES);
	const plotted = shown.map(plottedPrices);
	const months = priceMonths(shown, lastYear);
	const monthIndexOf = new Map(months.map((m, i) => [m.key, i]));
	const prices = plotted.flat().map((p) => p.unitPriceCents);
	// `reduce`, not `Math.min(...prices)`: a spread of a long history can hit the argument limit.
	const ticks = priceTicks(
		prices.reduce((min, p) => Math.min(min, p)),
		prices.reduce((max, p) => Math.max(max, p)),
	);
	const lo = ticks[0];
	const span = ticks[2] - ticks[0];
	const yOf = (cents: number) => (cents - lo) / span;

	const series = shown.map((store, storeIndex): PriceChartSeries => {
		const headline = storeIndex === 0;
		const points = plotted[storeIndex].map(
			(p): PriceChartPoint => ({
				monthIndex: monthIndexOf.get(p.monthKey) ?? 0,
				yFraction: yOf(p.unitPriceCents),
				offerOnly: p.offerOnly,
			}),
		);
		return {
			storeName: store.storeName,
			marker: MARKERS[storeIndex],
			headline,
			dotsText: dotsTextOf(store),
			points,
			segments: store.packRange ? [] : segmentsOf(points, !headline),
			labelFraction: points[points.length - 1].yFraction,
		};
	});
	const labels = spreadLabels(
		series.map((s) => s.labelFraction),
		LABEL_GAP,
	);
	for (const [i, s] of series.entries()) s.labelFraction = labels[i];

	const tooltips: PriceTooltip[] = [];
	for (const [monthIndex, month] of months.entries()) {
		const rows = shown.flatMap((store, storeIndex): PriceTooltipRow[] => {
			const point = store.points.find((p) => p.monthKey === month.key);
			return point ? [tooltipRow(store, storeIndex, point, history.unit)] : [];
		});
		if (rows.length === 0) continue;
		tooltips.push({
			monthIndex,
			title:
				rows.length === 1
					? `${month.longLabel} · ${rows[0].storeName}`
					: month.longLabel,
			rows,
		});
	}

	const [headlineStore] = history.stores;
	const { title, printedName } = titlesOf(history);
	return {
		productId: history.productId,
		title,
		printedName,
		fullName: printedName ? `${title}, ${printedName}` : title,
		months,
		unitLabel: cardUnitLabelOf(history),
		offers: headlineStore.points.every((p) => p.offerOnly)
			? "always"
			: headlineStore.points[headlineStore.points.length - 1].offerOnly
				? "latest"
				: null,
		priceBySize: priceBySizeOf(history),
		...headlineOf(headlineStore, lastYear),
		footer: `${describeCount(history.purchaseCount, "purchase")} · ${formatCurrency(history.spentCents)} spent`,
		ticks: ticks.map((cents) => ({
			label:
				ticks[2] >= WHOLE_EURO_TICKS_FROM_CENTS
					? formatWholeCurrency(cents)
					: formatCurrency(cents),
			fraction: yOf(cents),
		})),
		series,
		hasOfferOnly: series.some((s) => s.points.some((p) => p.offerOnly)),
		hiddenStoreCount: history.stores.length - shown.length,
		tooltips,
	};
}

/** The groups products are shown in, in their order — see `PricesPage` for what each holds. */
const PRICE_GROUPS = ["changed", "pack", "noComparison", "same"] as const;
type PriceGroup = (typeof PRICE_GROUPS)[number];

/** Each product in its group, by its headline store alone. Every group keeps `ranked`'s order. */
function groupPriceHistories(
	ranked: ProductPriceHistory[],
	lastYear: number,
): Record<PriceGroup, ProductPriceHistory[]> {
	const groups: Record<PriceGroup, ProductPriceHistory[]> = {
		changed: [],
		pack: [],
		noComparison: [],
		same: [],
	};
	for (const history of ranked) {
		const store = history.stores[0];
		const { change } = headlineOf(store, lastYear);
		if (store.packRange) groups.pack.push(history);
		else if (change === null) groups.noComparison.push(history);
		else if (change.direction === "same") groups.same.push(history);
		else groups.changed.push(history);
	}
	return groups;
}

const rowGroup = (
	title: string,
	note: string,
	cards: PriceCard[],
): PriceRowGroup | null => (cards.length > 0 ? { title, note, cards } : null);

/** Why there's no comparison, in words true of every product in the group. */
function noComparisonNote(histories: ProductPriceHistory[]): string {
	const monthCounts = histories.map((h) => solidPoints(h.stores[0]).length);
	// Two regular months and still no comparison: the first was free.
	if (monthCounts.some((count) => count > 1))
		return "Not enough prices to compare yet.";
	// A product only ever bought on offer has no month at the regular price.
	return monthCounts.includes(0)
		? "Fewer than two months at the regular price so far."
		: "One month at the regular price so far.";
}

/**
 * The whole page: `ranked` in card order (`rankPriceHistoryBySpend`), which
 * each group keeps, and the count of purchases the query left out for want of
 * a printed weight or volume.
 */
export function buildPricesPage(
	ranked: ProductPriceHistory[],
	omittedForNoPrintedAmount: number,
): PricesPage {
	const lastYear = latestYear(ranked);
	const groups = groupPriceHistories(ranked, lastYear);
	const cardsOf = (group: PriceGroup) =>
		groups[group].map((history) => buildCard(history, lastYear));
	const noComparison = cardsOf("noComparison");
	const same = cardsOf("same");
	return {
		productCount: ranked.length,
		changed: cardsOf("changed"),
		pack: rowGroup(
			"Price depends on the pack",
			// Words true of every product in the group, as in `noComparisonNote`.
			groups.pack.some((h) => h.stores[0].packRange?.sizesDiffer)
				? "These packs can differ in size, so there's no percentage."
				: "These packs can differ in weight and the receipts don't include it, so there's no percentage.",
			cardsOf("pack"),
		),
		noComparison: rowGroup(
			"No comparison yet",
			noComparisonNote(groups.noComparison),
			noComparison,
		),
		same: rowGroup(
			"Same price",
			// The price shown is the regular one, so a later offer isn't the latest price.
			same.some((c) => c.offers === "latest")
				? "The latest regular price is the same as the first."
				: "The latest price is the same as the first.",
			same,
		),
		omittedNote:
			omittedForNoPrintedAmount === 0
				? null
				: omittedForNoPrintedAmount === 1
					? "1 purchase isn't shown because its receipt doesn't include the weight or volume."
					: `${omittedForNoPrintedAmount} purchases aren't shown because their receipts don't include the weight or volume.`,
	};
}

/** The dashboard's table is six rows at most; a phone shows the first three. */
const PANEL_ROW_CAP = 6;

export interface PricePanelRow {
	productId: string;
	/** "Chicken breast". */
	title: string;
	/** "per kg", or `null` for a price per item, which needs no saying. */
	unitText: string | null;
	/** The name on the receipt, where another row has the same title; else `null`. */
	printedName: string | null;
	/** The headline store, or `null` where the whole panel shares one. */
	storeName: string | null;
	/** The first regular price; `null` with only one to show. */
	first: { priceText: string; monthText: string } | null;
	/** The latest regular price, or a range where packs vary in weight. */
	latestText: string;
	kind: "price" | "offer" | "pack";
	change: PriceCard["change"];
	/** What the row says, in full, for a screen reader. */
	sentence: string;
	/** `monthIndex` is into the panel's shared months; `yFraction` is the row's own scale. */
	points: Omit<PriceChartPoint, "offerOnly">[];
	/** Packs that vary in weight are dots: a line between them would read as a trend. */
	joined: boolean;
}

export interface PricePanel {
	rows: PricePanelRow[];
	/** The one store behind every row, or `null` where they differ. */
	storeName: string | null;
	/** "May", where every row that has a first price starts in the same month. */
	firstMonthText: string | null;
	/** How many months the rows' lines share, first to last. */
	monthCount: number;
}

/**
 * The least a sparkline's scale spans: ±10% around the average price. Without
 * a floor every line stretches to fill its plot, and a 1% move draws the same
 * full swing as a 50% one.
 */
const SPARKLINE_MIN_SPREAD = 0.1;

/**
 * Where each price sits on its row's own scale, 0–1: the prices' range, widened
 * to at least `SPARKLINE_MIN_SPREAD` around their average, so a small move
 * draws as a small move and a flat line sits mid-plot. All zero, there's no
 * range even then, and the line still sits mid-plot.
 */
function sparklineScale(prices: number[]): (cents: number) => number {
	const average = prices.reduce((sum, p) => sum + p, 0) / prices.length;
	const lo = Math.min(...prices, average * (1 - SPARKLINE_MIN_SPREAD));
	const hi = Math.max(...prices, average * (1 + SPARKLINE_MIN_SPREAD));
	return (cents) => (hi === lo ? 0.5 : (cents - lo) / (hi - lo));
}

/** The regular prices a row draws — or its offers, when it has nothing else. */
function sparklinePrices(store: StorePriceHistory): PlottedPrice[] {
	const plotted = plottedPrices(store);
	const regular = plotted.filter((p) => !p.offerOnly);
	return regular.length > 0 ? regular : plotted;
}

function buildPanelRow(
	history: ProductPriceHistory,
	lastYear: number,
	monthIndexOf: Map<string, number>,
): PricePanelRow {
	const store = history.stores[0];
	const { priceText, change, sentence } = headlineOf(store, lastYear);
	const solid = solidPoints(store);
	const prices = sparklinePrices(store);
	const yOf = sparklineScale(prices.map((p) => p.unitPriceCents));
	const pack = store.packRange !== null;
	return {
		productId: history.productId,
		...titlesOf(history),
		unitText:
			!pack && history.unit === "pieces" ? null : cardUnitLabelOf(history),
		storeName: store.storeName,
		first:
			pack || solid.length < 2
				? null
				: {
						priceText: formatCurrency(solid[0].unitPriceCents),
						monthText: panelMonth(solid[0].monthKey, lastYear),
					},
		latestText: priceText,
		kind: pack ? "pack" : solid.length === 0 ? "offer" : "price",
		change,
		sentence,
		points: prices.map((p) => ({
			monthIndex: monthIndexOf.get(p.monthKey) ?? 0,
			yFraction: yOf(p.unitPriceCents),
		})),
		joined: !pack,
	};
}

/** "May", or "May 2025" when it isn't the page's latest year. */
function panelMonth(monthKey: string, lastYear: number): string {
	const date = monthDate(monthKey);
	return formatDate(
		date,
		LOCALE,
		date.getFullYear() === lastYear
			? { month: "short" }
			: { month: "short", year: "numeric" },
	);
}

/** The value every item shares, or `null` where they differ or there are none. */
function sharedValue(values: string[]): string | null {
	return new Set(values).size === 1 ? values[0] : null;
}

/**
 * The dashboard's "Prices" table: the first few of `ranked`
 * (`rankPriceHistoryBySpend`) in the page's group order, so a price that
 * changed gets in before one that didn't — then the biggest change first.
 * Each row draws only its headline store, on one month axis for all of them,
 * so the lines can be read down the table. `null` when no product qualifies —
 * the section isn't drawn at all.
 */
export function buildPricePanel(
	ranked: ProductPriceHistory[],
): PricePanel | null {
	if (ranked.length === 0) return null;
	// Over every ranked product, as `/prices` reckons it, so a row names a year
	// only where that page does.
	const lastYear = latestYear(ranked);
	const groups = groupPriceHistories(ranked, lastYear);
	const changeOf = ({ stores }: ProductPriceHistory) =>
		Math.abs(stores[0].changePercent ?? 0);
	const shown = PRICE_GROUPS.flatMap((group) =>
		groups[group].map((history) => ({ group, history })),
	).slice(0, PANEL_ROW_CAP);
	const histories = [
		...shown
			.filter(({ group }) => group === "changed")
			.sort((a, b) => changeOf(b.history) - changeOf(a.history)),
		...shown.filter(({ group }) => group !== "changed"),
	].map(({ history }) => history);

	const months = monthSpan(
		histories.flatMap((h) =>
			sparklinePrices(h.stores[0]).map((p) => p.monthKey),
		),
	);
	const monthIndexOf = new Map(months.map((key, i) => [key, i]));
	const rows = histories.map((h) => buildPanelRow(h, lastYear, monthIndexOf));
	const storeName = sharedValue(histories.map((h) => h.stores[0].storeName));
	const titles = rows.map((row) => row.title);
	return {
		rows: rows.map((row) => ({
			...row,
			storeName: storeName === null ? row.storeName : null,
			printedName:
				titles.filter((title) => title === row.title).length > 1
					? row.printedName
					: null,
		})),
		storeName,
		firstMonthText: sharedValue(
			rows.flatMap((row) => (row.first ? [row.first.monthText] : [])),
		),
		monthCount: months.length,
	};
}

/** Every month from the earliest key to the latest, as "2026-05" keys. */
function monthSpan(keys: string[]): string[] {
	const sorted = [...keys].sort();
	return monthKeysInRange(
		monthDate(sorted[0]),
		monthDate(sorted[sorted.length - 1]),
	);
}
