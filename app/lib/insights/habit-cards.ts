import {
	FOOD_GROUP_COLOR,
	foodKey,
	foodKind,
	shortFoodName,
	stripeColor,
} from "~/lib/foods";
import { subcategoryIdFor } from "~/lib/receipt-taxonomy";
import {
	amountText,
	type Bought,
	changeText,
	groupBy,
	listSheet,
	lowerFirst,
	measure,
	oncePerTrip,
	packs,
	share,
	sum,
	times,
} from "./amounts";
import {
	dayMonth,
	firstDay,
	MONTH_NAMES,
	mondayOf,
	monthOf,
	shortMonth,
	yearOf,
} from "./period";
import {
	groupOf,
	isKnownFood,
	isTelling,
	itemRows,
	pictureOf,
	purchaseRows,
	type Scope,
} from "./scope";
import type { Made, SheetRow } from "./types";

/** The cards about what keeps coming back, what is new and what stopped. */

/** A card, and the products it is about, so that no other card repeats them. */
export interface About {
	made: Made;
	names: string[];
}
const NOTHING: About = { made: null, names: [] };

const colorOf = (item: Bought): string => FOOD_GROUP_COLOR[groupOf(item)];

/** Products by how many trips had them, most first. */
const byTrips = (
	list: readonly Bought[],
): { name: string; count: number; own: Bought[] }[] =>
	[...groupBy(list, ({ name }) => name)]
		.map(([name, own]) => ({ name, own, count: oncePerTrip(own).length }))
		.sort((a, b) => b.count - a.count);

/* ---------- On autopilot ---------- */

/**
 * The longest row of weeks with one product in each. A week without receipts
 * is a week nothing is known about, so it is skipped.
 */
export function streakCard(scope: Scope): About {
	const { items, all, isYear, isCurrent, from } = scope;
	const weeks = [...new Set(all.map(({ day }) => mondayOf(day)))];
	const weekNumber = new Map(weeks.map((monday, index) => [monday, index]));
	const inYear = (monday: number) => monday >= from - 6;
	const byName = groupBy(all, ({ name }) => name);

	let best: { name: string; weeks: number; last: number } | null = null;
	for (const name of new Set(
		items.filter(isTelling).map((item) => item.name),
	)) {
		const own = new Set(
			byName.get(name)?.map(({ day }) => weekNumber.get(mondayOf(day)) ?? 0),
		);
		let length = 0;
		let previous = Number.NaN;
		for (const week of own) {
			length = week === previous + 1 ? length + 1 : 1;
			previous = week;
			// A year counts its own weeks; a month asks whether it still goes on.
			const counts = isYear ? inYear(weeks[week]) : week >= weeks.length - 2;
			const size = isYear
				? Math.min(length, weeks.slice(0, week + 1).filter(inYear).length)
				: length;
			if (counts && size > 4 && size > (best?.weeks ?? 0)) {
				best = { name, weeks: size, last: week };
			}
		}
	}
	if (!best) return NOTHING;

	const { name, weeks: size, last } = best;
	const start = weeks[last - size + 1];
	const end = weeks[last] + 6;
	const own = byName.get(name) ?? [];
	const title = `${name}, ${size} weeks in a row`;
	const made: Made = {
		sheet: listSheet(
			title,
			"Weeks without any receipts are skipped.",
			purchaseRows(
				scope,
				own.filter(({ day }) => day >= start && day <= end),
			),
		),
		card: {
			id: "streak",
			says: title,
			label: isYear ? "Longest habit" : "On autopilot",
			title,
			weeks: Math.min(size, 53),
			isOpen: isCurrent && !isYear,
			picture: pictureOf(own[0]),
			color: colorOf(own[0]),
		},
	};
	return { made, names: [name] };
}

/* ---------- Two of a kind ---------- */

/** Pairs that are fun side by side, with the colour each side gets. */
const RIVALS: [id: string, color: string][][] = [
	[
		["bananas", "#ffd43b"],
		["apples", "#d62f41"],
	],
	[
		["pasta", "#ffd45e"],
		["rice", "#c9b79a"],
	],
	[
		["dark-chocolate", "#7a4a35"],
		["crisps", "#ffb52e"],
	],
	[
		["tomatoes", "#e8432c"],
		["peppers", "#f4b019"],
	],
	[
		["carrots", "#ff7a26"],
		["broccoli", "#3f9142"],
	],
	[
		["strawberries", "#ec3750"],
		["asparagus", "#7fae4e"],
	],
	[
		["potatoes", "#caa468"],
		["onions", "#d09a5b"],
	],
	[
		["gouda", "#ffbf3d"],
		["feta", "#b9cde0"],
	],
];

const FRESH = [
	subcategoryIdFor("PRODUCE", "Fresh Fruit"),
	subcategoryIdFor("PRODUCE", "Fresh Vegetables"),
];

/** One of the pairs above, or the two fruits or two vegetables bought most. */
export function rivalsCard(scope: Scope, taken: readonly string[]): About {
	const { items } = scope;
	const topTwo = FRESH.map((id) =>
		byTrips(
			items.filter(
				(item) =>
					item.subcategoryId === id &&
					isTelling(item) &&
					!taken.includes(item.name),
			),
		)
			.slice(0, 2)
			.map(({ name }): [string, string] => [foodKey(name), stripeColor(name)]),
	).filter((pair) => pair.length === 2);

	const [pair] = [...RIVALS, ...topTwo]
		.map((names) => {
			const lists = names.map(([key]) =>
				items.filter(({ name }) => foodKey(name) === key),
			);
			const counting = measure(...lists);
			const isSized = counting.unit !== "pack" && lists.every((l) => l.length);
			return {
				isSized,
				note: counting.note,
				trips: sum(lists, (list) => oncePerTrip(list).length),
				sides: names
					.map(([, color], side) => {
						const own = lists[side];
						const trips = oncePerTrip(own).length;
						const amount = isSized ? sum(own, counting.of) : trips;
						return {
							own,
							color,
							amount,
							text:
								counting.unit !== "pack"
									? amountText(amount, counting.unit)
									: times(amount),
						};
					})
					.sort((a, b) => b.amount - a.amount),
			};
		})
		.filter(
			({ trips, sides: [first, second] }) =>
				second.amount > 0 && trips > 2 && second.amount / first.amount >= 0.5,
		)
		.sort((a, b) => b.trips - a.trips);
	if (!pair) return NOTHING;

	const sides = pair.sides.map((side) => ({ ...side, name: side.own[0].name }));
	const total = sum(sides, ({ amount }) => amount);
	const made: Made = {
		sheet: {
			title: `${sides[0].name} or ${lowerFirst(sides[1].name)}`,
			note: pair.isSized
				? pair.note
				: "Counts how often, because some sizes are missing.",
			groups: sides.map(({ name, text, own }) => ({
				title: name,
				value: text,
				rows: purchaseRows(scope, own),
			})),
		},
		card: {
			id: "rivals",
			says: sides.map(({ name, text }) => `${name} ${text}`).join(" against "),
			sides: sides.map(({ name, text, color, own, amount }) => ({
				name: shortFoodName(name),
				amount: text,
				color,
				picture: pictureOf(own[0]),
				share: share(amount, total),
			})),
		},
	};
	return { made, names: sides.map(({ name }) => name) };
}

/* ---------- Bought often ---------- */

/**
 * What the streak already shows never comes here. What the pair and the price
 * show only does when nothing else was bought often enough.
 */
export function oftenCard(
	scope: Scope,
	streak: readonly string[],
	alsoTaken: readonly string[],
): Made {
	const { items, here, isYear } = scope;
	const usual = byTrips(
		items.filter((item) => isTelling(item) && !streak.includes(item.name)),
	).filter(({ count }) => count > 2);
	const often = usual.find(({ name }) => !alsoTaken.includes(name)) ?? usual[0];
	if (!often || here.length < 4) return null;

	const { name, count, own } = often;
	const had = new Set(own.map(({ receiptId }) => receiptId));
	const months = MONTH_NAMES.map(
		(_, month) =>
			oncePerTrip(own).filter(({ day }) => monthOf(day) === month).length,
	);
	const most = Math.max(...months);
	const said = `in ${count} of ${here.length} trips`;
	return {
		sheet: {
			title: name,
			note: "Everyday basics such as milk are left out.",
			groups: [
				{
					title: `In ${count} of ${here.length} trips`,
					rows: purchaseRows(scope, own),
				},
			],
		},
		card: {
			id: "often",
			says: `${name} ${said}`,
			name: shortFoodName(name),
			count,
			trips: here.length,
			picture: pictureOf(own[0]),
			color: colorOf(own[0]),
			isYear,
			ticks: isYear
				? months.map((n) => ({ height: share(n, most), isOn: n > 0 }))
				: here.map(({ id }) => ({ height: 1, isOn: had.has(id) })),
		},
	};
}

/* ---------- First time ---------- */

/** Only once a year of months tells what is really new. */
export function firstCard(scope: Scope): Made {
	const { isYear, past, before, here, items, year, month, months } = scope;
	if (isYear || before.length === 0) return null;
	const known = new Set(past.map(({ name }) => name));
	const fresh = [
		...new Map(
			items
				.filter((item) => isKnownFood(item) && !known.has(item.name))
				.map((item) => [item.name, item]),
		).values(),
	];
	const start = firstDay(year - 1, month);
	const fullMonths = [
		...groupBy(
			before.filter(({ day }) => day >= start),
			({ day }) => yearOf(day) * 12 + monthOf(day),
		).values(),
	].filter((trips) => trips.length * 2 >= here.length).length;
	if (fresh.length === 0 || fullMonths < 10) return null;

	const [firstYear, firstMonth] = months[0].split("-").map(Number);
	return {
		sheet: listSheet(
			"First time",
			`Never on an earlier receipt, since ${shortMonth(firstMonth - 1)} ${firstYear}.`,
			itemRows(fresh),
		),
		card: {
			id: "first",
			says: `First time: ${fresh.map(({ name }) => name).join(", ")}`,
			items: fresh.slice(0, 3).map((item) => ({
				name: shortFoodName(item.name),
				picture: pictureOf(item),
			})),
		},
	};
}

/* ---------- Given up? ---------- */

/** A snack bought eight times or more, and then not for six weeks. */
export function goneCard(scope: Scope): Made {
	const { isYear, past, items, before, here, from, until, year, month } = scope;
	if (isYear) return null;
	const nowNames = new Set(items.map(({ name }) => name));
	const [gone] = [
		...groupBy(
			past.filter(
				(item) =>
					item.day > from - 240 &&
					isTelling(item) &&
					groupOf(item) === "snacks" &&
					!nowNames.has(item.name),
			),
			({ name }) => name,
		),
	]
		.map(([name, own]) => ({ name, own, last: own[own.length - 1] }))
		.filter(({ own, last }) => {
			const days = until - last.day;
			return own.length > 7 && days > 45 && days < 125;
		});
	if (!gone) return null;

	const { name, own, last } = gone;
	const title = `No ${lowerFirst(name)} since ${dayMonth(last.day)}`;
	return {
		sheet: listSheet(
			name,
			"A snack you often bought, then stopped.",
			purchaseRows(scope, own),
		),
		card: {
			id: "gone",
			says: title,
			title,
			picture: pictureOf(last),
			color: colorOf(last),
			months: [5, 4, 3, 2, 1, 0].map((ago) => {
				const start = firstDay(year, month - ago);
				const end = firstDay(year, month - ago + 1);
				const isIn = ({ day }: { day: number }) => day >= start && day < end;
				return {
					label: MONTH_NAMES[monthOf(start)].charAt(0),
					isOn: own.some(isIn),
					isBlank: !before.some(isIn) && !here.some(isIn),
				};
			}),
		},
	};
}

/* ---------- More and less than last year ---------- */

/** Counted by a card of their own. */
const HAS_OWN_CARD = new Set([
	"poultry",
	"red-meat",
	"red-fish",
	"white-fish",
	"egg",
]);

export function movesCard({ items, lastYear, year }: Scope): Made {
	if (!lastYear) return null;
	const counts = (item: Bought) =>
		isKnownFood(item) && !HAS_OWN_CARD.has(foodKind(item.name) ?? "");
	const then = groupBy(lastYear.filter(counts), ({ name }) => name);
	const moves = [...groupBy(items.filter(counts), ({ name }) => name)]
		.flatMap(([name, now]) => {
			const old = then.get(name);
			if (!old || old.length + now.length < 15) return [];
			const { unit, of } = measure(old, now);
			const [before, after] = [sum(old, of), sum(now, of)];
			return {
				name,
				picture: pictureOf(now[0]),
				change:
					unit === "pack"
						? `${before} → ${packs(after)}`
						: changeText(before, after, unit) +
							(unit === "piece" ? " pieces" : ""),
				by: Math.log(after / before),
			};
		})
		.sort((a, b) => b.by - a.by);
	const more = moves.filter(({ by }) => by > 0.15);
	const less = moves.filter(({ by }) => by < -0.15).reverse();
	const shown = [...more.slice(0, 2), ...less.slice(0, 2)];
	if (shown.length < 2) return null;

	const title = `More and less than ${year - 1}`;
	const rows = (list: typeof moves): SheetRow[] =>
		list.slice(0, 10).map(({ name, picture, change }) => ({
			name,
			picture,
			value: change,
		}));
	return {
		sheet: {
			title,
			note: "Counts packs when a size is missing.",
			groups: [
				{ title: "More", rows: rows(more) },
				{ title: "Less", rows: rows(less) },
			].filter((group) => group.rows.length > 0),
		},
		card: {
			id: "moves",
			says: `Against ${year - 1}: ${shown.map(({ name, change }) => `${name} ${change}`).join(", ")}`,
			title,
			rows: shown.map(({ name, change, picture }) => ({
				name: shortFoodName(name),
				change,
				picture,
			})),
		},
	};
}
