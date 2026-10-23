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
 */

import { describeCount, formatCurrency, formatDate } from "~/lib/format";
import type {
	PriceHistoryPoint,
	PriceHistoryUnit,
	ProductPriceHistory,
	StorePriceHistory,
} from "~/lib/price-history";

/** Lines drawn per card: the headline store and the next two by spend. */
export const MAX_CHART_STORES = 3;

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
	points: PriceChartPoint[];
	segments: PriceChartSegment[];
	/** Where the store's direct label sits at the right edge — its latest point, nudged clear of the others. */
	labelFraction: number;
}

export interface PriceTooltipRow {
	storeName: string;
	marker: StoreMarker;
	headline: boolean;
	/** "€1.22 per kg". */
	valueText: string;
	/** "3 purchases · €1.19–€1.25", "Offer price only", "You paid €0.79 with your card". */
	details: string[];
}

export interface PriceTooltip {
	monthIndex: number;
	/** "July 2026 · MERCADONA" for one store, "July 2026" when several share the month. */
	title: string;
	rows: PriceTooltipRow[];
}

export interface PriceCard {
	productId: string;
	title: string;
	/** The card's month axis — see `priceMonths`. */
	months: PriceMonth[];
	/** "per kg" / "per l" / "per item". */
	unitLabel: string;
	/** The headline store's latest regular price. */
	priceText: string;
	/** "Up 4% at MERCADONA since May, from €1.20." */
	sentence: string;
	/** The header's figure; `null` until the headline store has two regular months. */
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

export interface PricesPage {
	cards: PriceCard[];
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
	for (let power = 1; ; power *= 10) {
		for (const mantissa of STEP_MANTISSAS) {
			const step = mantissa * power;
			// Whole cents only — a 1.5c step would print as a rounded, uneven scale.
			if (!Number.isInteger(step)) continue;
			const start = Math.floor(lo / step) * step;
			if (start + 2 * step >= hi)
				return [start, start + step, start + 2 * step];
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
	const namesYears =
		first.getFullYear() !== last.getFullYear() ||
		last.getFullYear() !== pageLatestYear;

	const months: Date[] = [];
	for (
		const cursor = new Date(first);
		cursor <= last;
		cursor.setMonth(cursor.getMonth() + 1)
	) {
		months.push(new Date(cursor));
	}
	// Seven labels fit the narrowest card; past that, every nth month.
	const every = Math.ceil(months.length / 7);
	let yearNamed: number | null = null;
	return months.map((date, index) => {
		const short = formatDate(date, LOCALE, { month: "short" });
		const showLabel = (months.length - 1 - index) % every === 0;
		const withYear =
			namesYears && showLabel && date.getFullYear() !== yearNamed;
		if (withYear) yearNamed = date.getFullYear();
		return {
			key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
			label: withYear
				? `${short} ${String(date.getFullYear()).slice(2)}`
				: short,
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

function headlineOf(
	store: StorePriceHistory,
	lastYear: number,
): Pick<PriceCard, "priceText" | "sentence" | "change"> {
	const solid = solidPoints(store);
	const latest = solid[solid.length - 1];
	const first = solid[0];
	const name = store.storeName;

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
	const change = store.changePercent;
	if (change === null) {
		return {
			priceText,
			sentence: `Latest price at ${name}, in ${sentenceMonth(latest.monthKey, lastYear)}. Only one month at the regular price so far, so no change yet.`,
			change: null,
		};
	}
	const since = sentenceMonth(first.monthKey, lastYear);
	const from = formatCurrency(first.unitPriceCents);
	if (change === 0) {
		return {
			priceText,
			sentence: `Same price at ${name} since ${since}.`,
			change: { direction: "same", text: "0%" },
		};
	}
	const up = change > 0;
	return {
		priceText,
		sentence: `${up ? "Up" : "Down"} ${Math.abs(change)}% at ${name} since ${since}, from ${from}.`,
		change: { direction: up ? "up" : "down", text: `${Math.abs(change)}%` },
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

function buildCard(history: ProductPriceHistory, lastYear: number): PriceCard {
	const shown = history.stores.slice(0, MAX_CHART_STORES);
	const months = priceMonths(shown, lastYear);
	const monthIndexOf = new Map(months.map((m, i) => [m.key, i]));
	const prices = shown.flatMap((s) => s.points.map((p) => p.unitPriceCents));
	// `reduce`, not `Math.min(...prices)`: a spread of a long history can hit the argument limit.
	const ticks = priceTicks(
		prices.reduce((min, p) => Math.min(min, p)),
		prices.reduce((max, p) => Math.max(max, p)),
	);
	const lo = ticks[0];
	const span = ticks[2] - ticks[0];
	const yOf = (cents: number) => (cents - lo) / span;
	const unitLabel = unitLabelOf(history.unit);

	const series = shown.map((store, storeIndex): PriceChartSeries => {
		const headline = storeIndex === 0;
		const points = store.points.map(
			(p): PriceChartPoint => ({
				monthIndex: monthIndexOf.get(p.monthKey) ?? 0,
				yFraction: yOf(p.unitPriceCents),
				offerOnly: p.offerOnly,
			}),
		);
		const segments = segmentsOf(points, !headline);
		return {
			storeName: store.storeName,
			marker: MARKERS[storeIndex],
			headline,
			points,
			segments,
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
			if (!point) return [];
			const count = describeCount(point.purchaseCount, "purchase");
			const range =
				point.minUnitPriceCents === point.maxUnitPriceCents
					? count
					: `${count} · ${formatCurrency(point.minUnitPriceCents)}–${formatCurrency(point.maxUnitPriceCents)}`;
			const details = [range];
			if (point.offerOnly) details.push("Offer price only");
			if (point.cardUnitPriceCents !== null) {
				details.push(
					`You paid ${formatCurrency(point.cardUnitPriceCents)} with your card`,
				);
			}
			return [
				{
					storeName: store.storeName,
					marker: MARKERS[storeIndex],
					headline: storeIndex === 0,
					valueText: `${formatCurrency(point.unitPriceCents)} ${unitLabel}`,
					details,
				},
			];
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

	return {
		productId: history.productId,
		title: history.productName,
		months,
		unitLabel,
		...headlineOf(history.stores[0], lastYear),
		footer: `${describeCount(history.purchaseCount, "purchase")} · ${formatCurrency(history.spentCents)} spent`,
		ticks: ticks.map((cents) => ({
			label: formatCurrency(cents),
			fraction: yOf(cents),
		})),
		series,
		hasOfferOnly: series.some((s) => s.points.some((p) => p.offerOnly)),
		hiddenStoreCount: history.stores.length - shown.length,
		tooltips,
	};
}

/**
 * The whole page: `ranked` in card order (`rankPriceHistoryBySpend`), and
 * the count of purchases the query left out for want of a printed weight or
 * volume.
 */
export function buildPricesPage(
	ranked: ProductPriceHistory[],
	omittedForNoPrintedAmount: number,
): PricesPage {
	const lastYear = latestYear(ranked);
	return {
		cards: ranked.map((h) => buildCard(h, lastYear)),
		omittedNote:
			omittedForNoPrintedAmount === 0
				? null
				: omittedForNoPrintedAmount === 1
					? "1 purchase isn't shown because its receipt doesn't include the weight or volume."
					: `${omittedForNoPrintedAmount} purchases aren't shown because their receipts don't include the weight or volume.`,
	};
}

/** The dashboard panel shows three cards, or six once there are six to show — never a ragged row. */
export function pricePanelCardCount(available: number): number {
	return available >= 6 ? 6 : Math.min(available, 3);
}

export interface PricePanelCard {
	productId: string;
	title: string;
	unitLabel: string;
	/** The headline store's latest regular price, as on `/prices`. */
	priceText: string;
	change: PriceCard["change"];
	/**
	 * The line under the price: "4% since May" beside the change arrow, or
	 * "Latest price" / "Offer price" while there's no change to show.
	 */
	summary: string;
	/** "at MERCADONA". */
	storeText: string;
	/** `/prices`'s full sentence, for a screen reader. */
	sentence: string;
	/**
	 * Months from the headline store's first purchase to its last; a point's
	 * `monthIndex` is into this span.
	 */
	monthCount: number;
	/** The sparkline's two ends, left and right — one when it spans a single month. */
	ends: PricePanelEnd[];
	/** The headline store only, scaled to its own prices so a small move still shows. */
	points: PriceChartPoint[];
	segments: PriceChartSegment[];
}

/** Under one end of a sparkline: the month, and the price that point plots. */
export interface PricePanelEnd {
	/** "Apr", or "Nov 25" — the axis label, year rules and all. */
	monthLabel: string;
	priceText: string;
}

export interface PricePanel {
	cards: PricePanelCard[];
}

/**
 * The least a sparkline's scale spans: ±10% around the average price. Without
 * a floor every line stretches to fill its plot, and a 1% move draws the same
 * full swing as a 50% one.
 */
const SPARKLINE_MIN_SPREAD = 0.1;

/**
 * A sparkline's headline store, between 10% and 90% of its plot — on its own
 * prices' range, widened to at least `SPARKLINE_MIN_SPREAD` around their
 * average, so a small move draws as a small move and a flat line sits mid-plot.
 */
function sparklinePoints(
	store: StorePriceHistory,
	monthIndexOf: Map<string, number>,
): PriceChartPoint[] {
	const prices = store.points.map((p) => p.unitPriceCents);
	const average = prices.reduce((sum, p) => sum + p, 0) / prices.length;
	const lo = Math.min(
		prices.reduce((min, p) => Math.min(min, p)),
		average * (1 - SPARKLINE_MIN_SPREAD),
	);
	const hi = Math.max(
		prices.reduce((max, p) => Math.max(max, p)),
		average * (1 + SPARKLINE_MIN_SPREAD),
	);
	return store.points.map((p) => ({
		monthIndex: monthIndexOf.get(p.monthKey) ?? 0,
		yFraction: 0.1 + (0.8 * (p.unitPriceCents - lo)) / (hi - lo),
		offerOnly: p.offerOnly,
	}));
}

/**
 * The dashboard's "Price history" panel: compact cards for the top of
 * `ranked` (`rankPriceHistoryBySpend`), each plotting only its headline
 * store. `null` when no product qualifies — the panel isn't drawn at all.
 */
export function buildPricePanel(
	ranked: ProductPriceHistory[],
): PricePanel | null {
	const shown = ranked.slice(0, pricePanelCardCount(ranked.length));
	if (shown.length === 0) return null;
	// Over every ranked product, as `/prices` reckons it, so a card's "since"
	// month reads the same on both pages.
	const lastYear = latestYear(ranked);

	const cards = shown.map((history): PricePanelCard => {
		const card = buildCard(history, lastYear);
		const store = history.stores[0];
		const solid = solidPoints(store);
		const summary =
			card.change === null
				? solid.length === 0
					? "Offer price"
					: "Latest price"
				: `${card.change.text} since ${sentenceMonth(solid[0].monthKey, lastYear)}`;
		const months = priceMonths([store], lastYear);
		const monthIndexOf = new Map(months.map((m, i) => [m.key, i]));
		const points = sparklinePoints(store, monthIndexOf);
		const first = store.points[0];
		const last = store.points[store.points.length - 1];
		const ends = [
			{
				monthLabel: months[0].label,
				priceText: formatCurrency(first.unitPriceCents),
			},
		];
		if (months.length > 1) {
			ends.push({
				monthLabel: months[months.length - 1].label,
				priceText: formatCurrency(last.unitPriceCents),
			});
		}
		return {
			productId: card.productId,
			title: card.title,
			unitLabel: card.unitLabel,
			priceText: card.priceText,
			change: card.change,
			summary,
			storeText: `at ${store.storeName}`,
			sentence: card.sentence,
			monthCount: months.length,
			ends,
			points,
			segments: segmentsOf(points, false),
		};
	});

	return { cards };
}
