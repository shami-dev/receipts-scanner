/**
 * The Mirror: how concentrated a household's spend is inside a group of things
 * it buys — "90% of your Fruits spend is bananas".
 *
 * Pure and separately tested, the way dashboard date maths lives in
 * `date-range.ts` and the net-price reduction in `receipt-net-price.ts` rather
 * than inside a query module. The query hands these functions rows it has
 * already summed per (group, member); everything below is arithmetic.
 */

import { type SubcategoryName, subcategoryKey } from "~/lib/receipt-taxonomy";

export interface ConcentrationMember {
	id: string;
	name: string;
	totalCents: number;
}

export interface Concentration {
	/** Spend across the members that count — see `memberCount`. */
	totalCents: number;
	/**
	 * Members with positive spend. Zero-spend members (a fully discounted line,
	 * a points redemption) are acquired but move no money, and the Mirror
	 * measures diversity *by spend*, so they are left out of every figure here.
	 */
	memberCount: number;
	/** The single largest member, or `null` for a group with no spend. */
	topName: string | null;
	/** The largest member's fraction of the group total, 0–1. `0` when empty. */
	topShare: number;
	/**
	 * Inverse Simpson index: how many equally-sized members would produce this
	 * same concentration. Runs from 1 (every cent on one member) up to
	 * `memberCount` (spend split perfectly evenly). `0` for an empty group.
	 */
	effectiveCount: number;
}

const EMPTY: Concentration = {
	totalCents: 0,
	memberCount: 0,
	topName: null,
	topShare: 0,
	effectiveCount: 0,
};

/**
 * The concentration of one flat list of members. The largest member and the
 * inverse-Simpson "effective count" are the two readings the plan calls for —
 * top-share answers "is it all one thing?", effective count answers "how many
 * things, really?".
 */
export function computeConcentration(
	members: ConcentrationMember[],
): Concentration {
	const spent = members.filter((m) => m.totalCents > 0);
	const totalCents = spent.reduce((sum, m) => sum + m.totalCents, 0);
	if (totalCents <= 0) return EMPTY;

	let top = spent[0];
	let sumOfSquares = 0;
	for (const m of spent) {
		if (m.totalCents > top.totalCents) top = m;
		const share = m.totalCents / totalCents;
		sumOfSquares += share * share;
	}

	return {
		totalCents,
		memberCount: spent.length,
		topName: top.name,
		topShare: top.totalCents / totalCents,
		// `Math.min` so float error in `sumOfSquares` can't push a perfectly even
		// group past its own member count and break the "1 … memberCount" range.
		effectiveCount: Math.min(spent.length, 1 / sumOfSquares),
	};
}

/**
 * One (subcategory, product) spend total. Structurally a subset of
 * `receipts.server.ts`'s `ProductSpendWithinSubcategoryRow`, redeclared here on
 * purpose so this module needs no server import and stays runnable anywhere.
 */
export interface SubcategoryProductSpend {
	subcategoryId: string;
	subcategoryName: string;
	productId: string;
	productName: string;
	totalCents: number;
}

export interface DiversityGroup {
	/** The parent subcategory's id — stable across renders, unlike its name. */
	id: string;
	name: string;
	totalCents: number;
	concentration: Concentration;
}

/**
 * Roll per-(subcategory, product) spend rows up into one concentration reading
 * per subcategory. Row order in is irrelevant; groups come out most-spent
 * first, which is also the order the Mirror shows them in.
 */
export function subcategoryDiversity(
	rows: SubcategoryProductSpend[],
): DiversityGroup[] {
	const groups = new Map<
		string,
		{ name: string; members: ConcentrationMember[] }
	>();

	for (const row of rows) {
		let group = groups.get(row.subcategoryId);
		if (group === undefined) {
			group = { name: row.subcategoryName, members: [] };
			groups.set(row.subcategoryId, group);
		}
		group.members.push({
			id: row.productId,
			name: row.productName,
			totalCents: row.totalCents,
		});
	}

	return [...groups.entries()]
		.map(([id, group]) => {
			const concentration = computeConcentration(group.members);
			return {
				id,
				name: group.name,
				totalCents: concentration.totalCents,
				concentration,
			};
		})
		.filter((group) => group.totalCents > 0)
		.sort((a, b) => b.totalCents - a.totalCents);
}

/**
 * Opportunity cost: a chunk of a year's discretionary grocery spend, priced in
 * something relatable — "EUR 240/yr on Snacks ≈ 13 months of Claude Pro". A
 * garnish on the Mirror: pure arithmetic over sums the query already returns,
 * the same shape as the dashboard's avg-monthly stat.
 */

/**
 * Subcategory names that are treats rather than staples. The stat is only
 * interesting for spend a household could plausibly redirect, so it never
 * annualises Vegetables or Milk.
 *
 * Typed as `SubcategoryName[]`, so a name that is not in the canonical
 * vocabulary is a compile error rather than a row that silently never matches.
 * That is the point of this list being controlled: while subcategories were
 * free text, a model returning "Sweets" instead of "Snacks" meant the
 * opportunity-cost stat quietly never fired, and nothing anywhere said so.
 *
 * Matched by `subcategoryKey`, the same key the database rows are built from,
 * so a stored name and a listed one agree here exactly when they are one row.
 */
export const DISCRETIONARY_SUBCATEGORIES: readonly SubcategoryName[] = [
	"Chocolate",
	"Sweets & Candy",
	"Crisps & Savoury Snacks",
	"Snack Bars",
	"Popcorn",
	"Biscuits",
	"Cakes & Pastries",
	"Ice Cream & Frozen Desserts",
	"Soft Drinks",
	"Energy & Sports Drinks",
];

export interface RecurringReference {
	label: string;
	monthlyCents: number;
}

/**
 * The one recurring cost annual treat spend is priced against. Claude Pro at
 * EUR 18/mo — a deliberately concrete, checkable number; update it if the price
 * moves. This is the "= 5 months of Claude" half of the framing.
 */
export const OPPORTUNITY_COST_REFERENCE: RecurringReference = {
	label: "Claude Pro",
	monthlyCents: 1800,
};

export interface OpportunityCost {
	/** The discretionary subcategory the figure is about, e.g. "Snacks". */
	subcategoryName: string;
	/** Projected 12-month spend on that subcategory, in cents. */
	annualCents: number;
	/** Whole months of `reference` that `annualCents` would cover (≥ 1). */
	referenceMonths: number;
	reference: RecurringReference;
}

/**
 * Below this many months of data an annualised figure is more noise than
 * signal — one holiday-party receipt in January would project to a year of it.
 * The stat stays hidden until the window is wide enough to mean something.
 */
export const MIN_MONTHS_FOR_PROJECTION = 3;

/**
 * Scale a partial-period spend up to a full year. `monthsObserved` is months
 * elapsed, not a count of months with receipts — same simplification the
 * dashboard's avg-monthly stat makes, so the two figures stay consistent.
 */
export function annualizeCents(
	observedCents: number,
	monthsObserved: number,
): number {
	if (monthsObserved <= 0 || observedCents <= 0) return 0;
	return Math.round((observedCents / monthsObserved) * 12);
}

/**
 * Pick the biggest-spend discretionary subcategory, annualise it, and price it
 * in `reference`. Returns `null` when fewer than `MIN_MONTHS_FOR_PROJECTION`
 * months have elapsed, when there is no discretionary spend, or when a year of
 * it wouldn't cover even one month of the reference — below that there is no
 * "opportunity" worth naming.
 */
export function opportunityCost(
	subcategorySpend: { subcategoryName: string; totalCents: number }[],
	monthsObserved: number,
	reference: RecurringReference = OPPORTUNITY_COST_REFERENCE,
): OpportunityCost | null {
	if (monthsObserved < MIN_MONTHS_FOR_PROJECTION) return null;
	if (reference.monthlyCents <= 0) return null;

	const discretionary = new Set(
		DISCRETIONARY_SUBCATEGORIES.map(subcategoryKey),
	);

	// Biggest single discretionary row. The query groups by subcategory id, and
	// no two categories share a discretionary subcategory name today, so "biggest
	// row" and "biggest name" are the same thing.
	let top: { subcategoryName: string; totalCents: number } | null = null;
	for (const row of subcategorySpend) {
		if (row.totalCents <= 0) continue;
		if (!discretionary.has(subcategoryKey(row.subcategoryName))) continue;
		if (top === null || row.totalCents > top.totalCents) top = row;
	}
	if (top === null) return null;

	const annualCents = annualizeCents(top.totalCents, monthsObserved);
	const referenceMonths = Math.floor(annualCents / reference.monthlyCents);
	if (referenceMonths < 1) return null;

	return {
		subcategoryName: top.subcategoryName,
		annualCents,
		referenceMonths,
		reference,
	};
}

/**
 * Annualised spend across *every* discretionary subcategory — the denominator
 * for the opportunity card's meter, whose numerator is the top subcategory's
 * own annual figure from `opportunityCost`. Both sides are projected the same
 * way, so the meter fill is a real ratio rather than two differently-scaled
 * numbers. Returns `0` for a non-positive span or no discretionary spend.
 */
export function discretionaryAnnualCents(
	subcategorySpend: { subcategoryName: string; totalCents: number }[],
	monthsObserved: number,
): number {
	const discretionary = new Set(
		DISCRETIONARY_SUBCATEGORIES.map(subcategoryKey),
	);
	const observed = subcategorySpend.reduce(
		(sum, row) =>
			row.totalCents > 0 &&
			discretionary.has(subcategoryKey(row.subcategoryName))
				? sum + row.totalCents
				: sum,
		0,
	);
	return annualizeCents(observed, monthsObserved);
}

/**
 * The one-liner shown under the stat — "≈ 13 months of Claude Pro". Descriptive,
 * not a nudge.
 */
export function describeOpportunityCost(o: OpportunityCost): string {
	const unit = o.referenceMonths === 1 ? "month" : "months";
	return `≈ ${o.referenceMonths} ${unit} of ${o.reference.label}`;
}

/**
 * A share as a bare whole-number percent, e.g. "72" or "<1".
 *
 * A share that rounds to zero but is not zero reads as a bug; "<1" reads as a
 * measurement. A genuinely empty share stays "0", and a zero denominator is
 * "0" rather than NaN.
 */
export function formatSharePercent(part: number, whole: number): string {
	if (whole <= 0) return "0";
	const share = part / whole;
	if (share <= 0) return "0";
	return share < 0.005 ? "<1" : String(Math.round(share * 100));
}

/**
 * The bare top-share number — shared between the Mirror bar's `amount` label
 * and the fuller line below it, so the two readings of the same figure can't
 * drift apart.
 *
 * `topShare` is already a fraction, hence the whole of 1. It is always > 0 by
 * the time it reaches here: `computeConcentration` only returns a non-empty
 * result when `totalCents > 0`, and the Mirror filters to `memberCount >= 2`.
 * So `formatSharePercent`'s zero branch is defensive here, never exercised.
 */
export function formatConcentrationSharePercent(c: Concentration): string {
	return formatSharePercent(c.topShare, 1);
}

/**
 * How many receipts a drill-down's product level rests on, said plainly.
 *
 * This used to be a gate: under five receipts the products were fetched,
 * thrown away, and replaced with a "not enough receipts yet" box. That
 * withheld figures the user could read straight off the receipt in front of
 * them, and it left the level total summing an empty array — so the panel
 * reported 0,00 € for a subcategory that plainly had spend. Small n is a
 * caveat, not a reason to hide the numbers.
 */
export function describeReceiptBasis(receiptCount: number): string {
	// Nothing in range: the level's own empty message already says so, and a
	// "From one receipt" note beside it would contradict it.
	if (receiptCount <= 0) return "";
	if (receiptCount === 1) {
		return "From one receipt — what you bought that trip, not yet a pattern.";
	}
	if (receiptCount === 2) {
		return "From 2 receipts — too few to read as a habit yet.";
	}
	return `From ${receiptCount} receipts.`;
}

/**
 * The line under the Mirror's bar. Descriptive, never a verdict — "90%
 * bananas", not "too many bananas".
 */
export function describeConcentrationShare(c: Concentration): string {
	if (c.memberCount === 0) return "No spend to reflect on";

	const top = c.topName ?? "one product";

	if (c.memberCount === 1) return `100% ${top} — the only kind bought`;

	return `${formatConcentrationSharePercent(c)}% ${top}`;
}

/**
 * The tooltip's other half — "1.5 of 3 kinds by spend". An effective count
 * (inverse-Simpson), not a raw product count; empty for a group with nothing
 * or exactly one kind to compare, where the number would be trivial.
 */
export function describeConcentrationKinds(c: Concentration): string {
	if (c.memberCount <= 1) return "";

	const effective =
		c.effectiveCount < 10
			? c.effectiveCount.toFixed(1)
			: String(Math.round(c.effectiveCount));

	return `${effective} of ${c.memberCount} kinds by spend`;
}
