import { FOOD_GROUP_COLOR, FOOD_GROUPS, type FoodGroup } from "~/lib/foods";
import {
	formatAmount,
	formatCurrency,
	formatShareLabel,
	formatWholeCurrency,
} from "~/lib/format";
import { subcategoryById } from "~/lib/receipt-taxonomy";
import {
	type Bought,
	euros,
	groupBy,
	items as itemCount,
	median,
	receipts as receiptCount,
	share,
	sum,
} from "./amounts";
import {
	dayMonth,
	dayOfMonth,
	MONTH_NAMES,
	monthKey,
	monthKeyOf,
	monthOf,
	weekdayOf,
} from "./period";
import {
	boughtRows,
	groupOf,
	monthRows,
	paid,
	type Scope,
	type Trip,
	tripRows,
} from "./scope";
import type { Sheet, SheetGroup, Slip, SlipBar, SlipRow } from "./types";

/** The paper receipt that opens the page: the total, when it was spent, on what. */

/** Every period's own list of groups, dearest first. */
export function spendByGroup({ lines }: Scope): [FoodGroup, Bought[]][] {
	const spent = (list: Bought[]) => sum(list, ({ cents }) => cents);
	return [...groupBy(lines, groupOf)].sort(
		([a, listA], [b, listB]) =>
			Number(a === "other") - Number(b === "other") ||
			spent(listB) - spent(listA),
	);
}

/** Rows on the paper before the smallest ones fold into "3 more". */
const MOST_ROWS = 7;
const ROWS_WHEN_FOLDED = 5;

export const groupSheet = (group: FoodGroup): string => `group-${group}`;
const ALL_GROUPS = "groups";

export function makeSlip(scope: Scope): {
	slip: Slip;
	sheets: Record<string, Sheet>;
} {
	const { lines, paidCents, isYear, until, from, to } = scope;
	const firstDayHere = scope.here[0]?.day ?? from;
	// A year whose first receipt is from February on, say.
	const startsLate = isYear && monthOf(firstDayHere) > 0;
	const itemsCents = sum(lines, ({ cents }) => cents);
	const groups = spendByGroup(scope).map(([group, list]) => ({
		group,
		list,
		name: FOOD_GROUPS[group],
		color: FOOD_GROUP_COLOR[group],
		cents: sum(list, ({ cents }) => cents),
	}));
	// Cents would push a four-figure row past the paper's edge.
	const isBig = groups.some(({ cents }) => cents >= 100_000);
	const bare = (cents: number) =>
		isBig ? formatWholeCurrency(cents).replace("€", "") : formatAmount(cents);

	const sheets: Record<string, Sheet> = {};
	for (const { group, list, name, cents } of groups) {
		const bySubcategory = [
			...groupBy(list, ({ subcategoryId }) => subcategoryId),
		]
			.map(([id, own]) => ({
				own,
				name: subcategoryById(id)?.name ?? name,
				cents: sum(own, (item) => item.cents),
			}))
			.sort((a, b) => b.cents - a.cents);
		sheets[groupSheet(group)] = {
			title: name,
			note: `${euros(cents)}, ${formatShareLabel(share(cents, itemsCents) * 100)} of ${isYear ? "the year" : scope.name}.`,
			groups: bySubcategory.map(({ own, ...subcategory }) => ({
				title: subcategory.name,
				value: euros(subcategory.cents),
				rows: boughtRows(scope, own),
			})),
		};
	}

	const extras = extraMoney(scope, itemsCents);
	sheets[ALL_GROUPS] = {
		title: "Everything by group",
		note: "Tap a group to see what is in it.",
		groups: [
			{
				rows: [
					...groups.map(({ group, name, color, list, cents }) => ({
						color,
						name,
						detail: itemCount(list.length),
						value: euros(cents),
						sheet: groupSheet(group),
					})),
					...extras.map(({ name, cents }) => ({
						name,
						value: formatCurrency(cents),
					})),
				],
			},
		],
	};

	const rows = groups.map(
		({ group, name, color, cents }): SlipRow => ({
			sheet: groupSheet(group),
			name,
			color,
			amount: bare(cents),
		}),
	);
	const extraRows = extras.map(
		({ name, cents }): SlipRow => ({
			sheet: ALL_GROUPS,
			name,
			amount: bare(cents),
		}),
	);
	if (rows.length > MOST_ROWS) {
		const folded = groups.slice(ROWS_WHEN_FOLDED);
		rows.splice(ROWS_WHEN_FOLDED, folded.length, {
			sheet: ALL_GROUPS,
			name: `${folded.length} more`,
			amount: bare(sum(folded, ({ cents }) => cents)),
		});
	}

	const spent = isYear ? spentByMonth(scope) : spentByWeek(scope);
	sheets.spent = {
		title: `Spent ${euros(paidCents)}`,
		note: spent.how,
		groups: spent.behind,
	};

	return {
		slip: {
			total: formatCurrency(paidCents),
			// A whole month or year is in the page's heading already.
			span:
				until >= to && !startsLate
					? ""
					: isYear
						? spanOf(firstDayHere, until)
						: `${until > from ? "1–" : ""}${dayOfMonth(until)} ${scope.name}`,
			items: itemCount(lines.length),
			note: spent.note,
			says: [`Spent ${euros(paidCents)}`, spent.note]
				.filter(Boolean)
				.join(". "),
			bars: spent.bars,
			rows: [...rows, ...extraRows],
			code: barcode(
				groups.map(({ color, cents }) => ({
					color,
					ink: share(cents, itemsCents),
				})),
			),
		},
		sheets,
	};
}

/** "1 Jan to 20 Dec", or the one day. */
const spanOf = (first: number, last: number): string =>
	last > first ? `${dayMonth(first)} to ${dayMonth(last)}` : dayMonth(last);

/** What was paid beyond the items: deposits, and discounts on a whole receipt. */
function extraMoney(
	{ here, paidCents }: Scope,
	itemsCents: number,
): { name: string; cents: number }[] {
	const deposits = sum(here, ({ depositCents }) => depositCents);
	const rest = paidCents - itemsCents - deposits;
	return [
		{ name: "Bottle deposits", cents: deposits },
		{ name: rest < 0 ? "Discounts" : "Not itemised", cents: rest },
	].filter(({ cents }) => cents !== 0);
}

const STRIPES = [5, 2, 3, 2, 2, 6, 2, 3, 2, 4, 2, 2];
const BARCODE_WIDTH = 190;

/**
 * Each group gets as much ink as it got money, and one stripe at least. Its
 * shares add up to less than one for a code that is shorter than a whole one.
 */
export function barcode(
	groups: readonly { color: string; ink: number }[],
): Slip["code"] {
	const code: Slip["code"] = [];
	let drawn = 0;
	let ink = 0;
	for (const group of groups) {
		ink += group.ink * BARCODE_WIDTH;
		do {
			const width = STRIPES[code.length % STRIPES.length];
			code.push({ width, color: group.color });
			drawn += width;
		} while (drawn < ink - 1.5);
	}
	return code;
}

interface Spent {
	note: string;
	how: string;
	behind: SheetGroup[];
	bars: SlipBar[];
}

function spentByWeek(scope: Scope): Spent {
	const { from, to, here, today, isCurrent, name } = scope;
	const weeks: { label: string; isLater: boolean; trips: Trip[] }[] = [];
	for (let first = from; first <= to; first += 7 - weekdayOf(first)) {
		const last = Math.min(to, first + 6 - weekdayOf(first));
		weeks.push({
			label:
				last > first
					? `${dayOfMonth(first)}–${dayOfMonth(last)}`
					: String(dayOfMonth(first)),
			isLater: isCurrent && first > today,
			trips: here.filter(({ day }) => day >= first && day <= last),
		});
	}
	const most = Math.max(...weeks.map(({ trips }) => paid(trips)));
	return {
		...comparedWithUsual(scope),
		bars: weeks.map(({ label, isLater, trips }) => ({
			label,
			value: paid(trips) > 0 ? euros(paid(trips)) : "",
			height: share(paid(trips), most),
			isTop: most > 0 && paid(trips) === most,
			isLater,
		})),
		behind: weeks
			.filter(({ trips }) => trips.length > 0)
			.reverse()
			.map(({ label, trips }) => ({
				title: `${label} ${name}`,
				value: euros(paid(trips)),
				rows: tripRows(trips),
			})),
	};
}

/**
 * The month against the usual one: the middle of the last twelve scanned about
 * as fully as this. While the month runs, only their same days count.
 */
function comparedWithUsual(scope: Scope): Pick<Spent, "note" | "how"> {
	const { here, before, from, to, until, isRunning, paidCents } = scope;
	const expected = isRunning
		? (here.length * (to - from + 1)) / (until - from + 1)
		: here.length;
	const usualMonths = [...groupBy(before, ({ day }) => monthKeyOf(day))]
		.slice(-12)
		.map(([, trips]) => trips)
		.filter((trips) => trips.length > 3 && trips.length * 2 >= expected)
		.map((trips) =>
			paid(
				isRunning
					? trips.filter(({ day }) => dayOfMonth(day) <= dayOfMonth(until))
					: trips,
			),
		);
	if (usualMonths.length < 3) {
		return {
			note: "",
			how: "After three full months, this compares with your usual month.",
		};
	}
	const how = `Your usual month is the middle one of ${
		usualMonths.length < 12
			? `the ${usualMonths.length} months you scanned most.`
			: "the last 12."
	}`;
	const usual = median(usualMonths);
	const gap = paidCents - usual;
	if (Math.abs(gap) < Math.max(500, usual * 0.05)) {
		return {
			how,
			note: isRunning ? "About as usual so far" : "About your usual month",
		};
	}
	const by = euros(Math.abs(gap));
	return {
		how,
		note: isRunning
			? `${by} ${gap > 0 ? "more" : "less"} than usual so far`
			: `${by} ${gap > 0 ? "over" : "under"} your usual month`,
	};
}

function spentByMonth(scope: Scope): Spent {
	const { here, year, today, key, isRunning } = scope;
	const byMonth = groupBy(here, ({ day }) => monthOf(day));
	const months = MONTH_NAMES.map((name, month) => {
		const trips = byMonth.get(month) ?? [];
		return { name, month, trips, cents: paid(trips) };
	});
	const most = Math.max(...months.map(({ cents }) => cents));
	const busiest = Math.max(...months.map(({ trips }) => trips.length));
	// Whole months only: not the one still running, and none scanned by halves.
	const full = months.filter(
		({ month, trips }) =>
			trips.length > 3 &&
			trips.length * 2 >= busiest &&
			!(isRunning && month === monthOf(today)),
	);
	return {
		note:
			full.length > 1
				? `About ${euros(Math.round(sum(full, ({ cents }) => cents) / full.length))} a month`
				: "",
		how: "Tap a month to open it.",
		behind: [{ rows: monthRows(scope, (trips) => euros(paid(trips))) }],
		bars: months.map(({ name, month, trips, cents }) => {
			const isLater = monthKey(year, month) > monthKeyOf(today);
			const what =
				trips.length > 0
					? `${euros(cents)}, ${receiptCount(trips.length)}`
					: isLater
						? "still to come"
						: "no receipts";
			return {
				label: name.charAt(0),
				value: "",
				height: share(cents, most),
				isTop: most > 0 && cents === most,
				isLater: isLater && trips.length === 0,
				...(trips.length > 0 && { period: monthKey(year, month) }),
				says: `${name} ${key}, ${what}`,
			};
		}),
	};
}
