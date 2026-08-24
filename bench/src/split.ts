/**
 * Deterministic dev/test split, stratified by capture type and length
 * bucket. Prompts, schema fiddling and adapter debugging happen on `dev`
 * only — see the "clean-experiment rules" in the bench plan. The split is
 * derived from the corpus itself (not hand-picked), so it is reproducible
 * from source rather than something to remember to keep in sync.
 */

import { createHash } from "node:crypto";

export type SplitName = "dev" | "test";

export type Splittable = {
	id: string;
	capture: string;
	lengthStratum: string;
};

/** ~1/3 dev, ~2/3 test — dev only needs to be big enough to iterate on. */
const DEV_FRACTION = 1 / 3;

function hashOrder(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

function groupKey(item: Splittable): string {
	return `${item.capture}:${item.lengthStratum}`;
}

/**
 * Assigns each item to "dev" or "test". Deterministic: re-running on the
 * same corpus always produces the same split. Stratified: allocation is
 * computed per (capture, lengthStratum) group so a rare combination (e.g.
 * the single `app-export:short` receipt) isn't swamped by the common ones.
 * Uses largest-remainder rounding so the *global* dev count matches
 * `Math.round(items.length * DEV_FRACTION)` exactly, not just on average.
 */
export function assignSplits(items: Splittable[]): Record<string, SplitName> {
	const groups = new Map<string, Splittable[]>();
	for (const item of items) {
		const key = groupKey(item);
		const group = groups.get(key);
		if (group) group.push(item);
		else groups.set(key, [item]);
	}

	const plan = [...groups.entries()].map(([key, group]) => {
		const sorted = [...group].sort((a, b) =>
			hashOrder(a.id).localeCompare(hashOrder(b.id)),
		);
		const exact = sorted.length * DEV_FRACTION;
		const devCount = Math.floor(exact);
		return { key, sorted, devCount, remainder: exact - devCount };
	});

	const targetDev = Math.round(items.length * DEV_FRACTION);
	let shortfall = targetDev - plan.reduce((sum, g) => sum + g.devCount, 0);

	const byRemainder = [...plan].sort((a, b) => {
		if (b.remainder !== a.remainder) return b.remainder - a.remainder;
		return hashOrder(a.key).localeCompare(hashOrder(b.key));
	});
	for (const group of byRemainder) {
		if (shortfall <= 0) break;
		group.devCount += 1;
		shortfall -= 1;
	}

	const assignment: Record<string, SplitName> = {};
	for (const group of plan) {
		group.sorted.forEach((item, index) => {
			assignment[item.id] = index < group.devCount ? "dev" : "test";
		});
	}
	return assignment;
}
