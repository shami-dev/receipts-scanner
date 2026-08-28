/**
 * The Mirror: how concentrated a household's spend is inside a group of things
 * it buys — "90% of your Fruits spend is bananas".
 *
 * Pure and separately tested, the way dashboard date maths lives in
 * `date-range.ts` and the net-price reduction in `receipt-net-price.ts` rather
 * than inside a query module. The query hands these functions rows it has
 * already summed per (group, member); everything below is arithmetic.
 */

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
 * The one-line reflection shown under a subcategory's bar. Descriptive, never a
 * verdict — "90% bananas", not "too many bananas".
 */
export function describeConcentration(c: Concentration): string {
	if (c.memberCount === 0) return "No spend to reflect on";

	const top = c.topName ?? "one product";

	if (c.memberCount === 1) return `100% ${top} — the only kind bought`;

	// A subcategory with hundreds of products can round the top share to 0;
	// "<1%" reads as a measurement, "0%" reads as a bug.
	const topShare =
		c.topShare < 0.005 ? "<1" : String(Math.round(c.topShare * 100));

	const effective =
		c.effectiveCount < 10
			? c.effectiveCount.toFixed(1)
			: String(Math.round(c.effectiveCount));

	return `${topShare}% ${top} · ${effective} of ${c.memberCount} kinds by spend`;
}
