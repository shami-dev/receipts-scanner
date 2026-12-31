import { FOOD_GROUP_COLOR } from "~/lib/foods";
import { formatCurrency } from "~/lib/format";
import {
	dotted,
	euros,
	groupBy,
	listSheet,
	share,
	sizeText,
	sum,
	times,
	trips as tripCount,
} from "./amounts";
import { dayMonth, weekdayOf } from "./period";
import {
	groupOf,
	monthRows,
	paid,
	pictureOf,
	type Scope,
	type Trip,
	tripRows,
} from "./scope";
import { spendByGroup } from "./slip";
import type { Made, SheetRow, TripsCard } from "./types";

/** The cards about going shopping: how often, where, how much at once. */

const WEEKDAYS = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];

export function tripsCard(scope: Scope): Made {
	const { here, from, to, today, isCurrent, isYear } = scope;
	const count = here.length;
	const days = new Set(here.map(({ day }) => day));
	const byWeekday = WEEKDAYS.map(
		(_, weekday) => here.filter(({ day }) => weekdayOf(day) === weekday).length,
	);
	const most = Math.max(...byWeekday);
	const favourite = byWeekday.indexOf(most);
	const hasFavourite =
		most / count >= 0.3 && byWeekday.filter((n) => n === most).length === 1;
	const note =
		count < 4
			? ""
			: hasFavourite
				? `often ${WEEKDAYS[favourite]}s`
				: !isYear && days.size < count - 2
					? `on ${days.size} days`
					: "no fixed day";
	const said = `${tripCount(count)}${note && `, ${note}`}.`;
	const sheet = listSheet(
		tripCount(count),
		"One receipt is one trip.",
		isYear
			? monthRows(scope, (trips) => tripCount(trips.length))
			: tripRows(here),
	);

	if (isYear) {
		return {
			sheet,
			card: {
				id: "weekday",
				says: said,
				count,
				note,
				bars: byWeekday.map((n, weekday) => ({
					label: WEEKDAYS[weekday].charAt(0),
					height: share(n, most),
					isTop: weekday === favourite,
				})),
			},
		};
	}
	const calendar: TripsCard["days"] = Array(weekdayOf(from)).fill("blank");
	for (let day = from; day <= to; day++) {
		calendar.push(
			days.has(day) ? "shop" : isCurrent && day > today ? "later" : "rest",
		);
	}
	return {
		sheet,
		card: {
			id: "trips",
			says: `${said} ${[...days].map(dayMonth).join(", ")}`,
			count,
			note,
			days: calendar,
		},
	};
}

/** "Mercado Santos", without the word every other name starts with too. */
const shortStore = (store: string): string =>
	store.replace(/^supermercados? /i, "");

/** Printed lines the small paper has room for, and letters in each. */
const PAPER_LINES = 3;
const PAPER_WIDTH = 12;

export function smallestCard({ here }: Scope): Made {
	const [trip] = here
		.filter(
			({ items, paidCents }) =>
				items.length < 4 &&
				paidCents > 0 &&
				items.some((item) => groupOf(item) !== "household"),
		)
		.sort(
			(a, b) => a.items.length - b.items.length || a.paidCents - b.paidCents,
		);
	if (!trip || here.length < 2) return null;

	const names = trip.items.map(({ name }) => name);
	const lines = (name: string) => Math.ceil(name.length / PAPER_WIDTH);
	const fits = sum(names, lines) <= PAPER_LINES;
	const firstTwo = names.slice(0, 2);
	const shown = fits
		? names
		: sum(firstTwo, lines) <= PAPER_LINES - 1
			? firstTwo
			: names.slice(0, 1);
	const hidden = names.length - shown.length;
	const total = formatCurrency(trip.paidCents);
	return {
		sheet: {
			title: "Smallest trip",
			note: "The receipt with the fewest items.",
			groups: [
				{
					title: dotted(trip.store, dayMonth(trip.day)),
					value: total,
					rows: trip.items.map((item) => ({
						picture: pictureOf(item),
						name: item.name,
						detail: dotted(item.printed, sizeText(item)),
						value: formatCurrency(item.cents),
						receiptId: trip.id,
					})),
				},
			],
		},
		card: {
			id: "smallest",
			says: `Smallest trip, ${dayMonth(trip.day)}: ${names.join(", ")}, ${total}`,
			total,
			store: hidden === 0 && sum(shown, lines) < PAPER_LINES ? trip.store : "",
			date: dayMonth(trip.day),
			items: shown,
			more: hidden > 0 ? `+${hidden} more` : "",
		},
	};
}

/** Each paper's coloured stack is as tall as its money, one colour per group. */
export function biggestCard(scope: Scope): Made {
	const { here, paidCents } = scope;
	if (here.length < 6) return null;
	const top = [...here]
		.sort((a, b) => b.paidCents - a.paidCents || b.day - a.day)
		.slice(0, 3);
	const order = spendByGroup(scope).map(([group]) => group);
	const parts = (trip: Trip) =>
		[...groupBy(trip.items, groupOf)]
			.map(([group, list]) => ({
				group,
				cents: sum(list, ({ cents }) => cents),
			}))
			.filter(({ cents }) => cents > 0)
			.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
			.map(({ group, cents }) => ({ cents, color: FOOD_GROUP_COLOR[group] }));
	return {
		sheet: listSheet(
			"Biggest trips",
			"The three receipts with the highest totals.",
			top.map((trip) => tripRows([trip])[0]),
		),
		card: {
			id: "biggest",
			says: `Three biggest trips: ${top
				.map(
					({ store, day, paidCents }) =>
						`${store}, ${dayMonth(day)}, ${formatCurrency(paidCents)}`,
				)
				.join("; ")}`,
			title: `${Math.round(share(paid(top), paidCents) * 100)}% of the money in 3 trips`,
			papers: top.map((trip) => ({
				total: formatCurrency(trip.paidCents),
				store: shortStore(trip.store),
				date: dayMonth(trip.day),
				height: share(trip.paidCents, top[0].paidCents),
				parts: parts(trip),
			})),
		},
	};
}

/** Round sums a window can stand for, in cents. */
const WINDOW_CENTS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].map(
	(amount) => amount * 100,
);
/** Three windows a floor and six floors is as tall as the street gets. */
const MOST_WINDOWS = 18;

/** A street where a building is as tall as the money spent there. */
export function storesCard({ here, isYear }: Scope): Made {
	const stores = [...groupBy(here, ({ store }) => store)]
		.map(([store, trips]) => ({ store, trips, cents: paid(trips) }))
		.sort((a, b) => b.cents - a.cents || b.trips.length - a.trips.length);
	if (stores.length < 2 || here.length < 4) return null;

	const each =
		WINDOW_CENTS.find((cents) => stores[0].cents / cents <= MOST_WINDOWS) ??
		WINDOW_CENTS[WINDOW_CENTS.length - 1];
	const rows: SheetRow[] = stores.map(({ store, trips, cents }) => ({
		name: store,
		detail: tripCount(trips.length),
		value: euros(cents),
	}));
	return {
		sheet: {
			title: `${stores.length} stores`,
			note: "Sorted by what you spent. One receipt is one trip.",
			groups: isYear
				? [{ rows }]
				: stores.map(({ store, trips, cents }) => ({
						title: store,
						value: euros(cents),
						// The title says the store already.
						rows: tripRows(trips, { withStore: false }),
					})),
		},
		card: {
			id: "stores",
			says: `${stores.length} stores: ${stores
				.slice(0, 4)
				.map(
					({ store, trips, cents }) =>
						`${store} ${times(trips.length)}, ${euros(cents)}`,
				)
				.join("; ")}`,
			count: stores.length,
			note: `One window is ${euros(each)}`,
			houses: stores.slice(0, 4).map(({ store, cents }) => ({
				store: shortStore(store),
				value: euros(cents),
				windows: Math.max(1, Math.round(cents / each)),
			})),
		},
	};
}
