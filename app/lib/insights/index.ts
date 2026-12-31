import { receipts as receiptCount } from "./amounts";
import {
	drinksCard,
	eggsCard,
	meatCard,
	nutsCard,
	plantsCard,
} from "./food-cards";
import {
	firstCard,
	goneCard,
	movesCard,
	oftenCard,
	rivalsCard,
	streakCard,
} from "./habit-cards";
import {
	MONTH_NAMES,
	monthKeyOf,
	monthOf,
	periodName,
	readPeriod,
	yearsOf,
} from "./period";
import { priceCard } from "./price-card";
import { readScope, type Scope } from "./scope";
import { makeSlip } from "./slip";
import { biggestCard, smallestCard, storesCard, tripsCard } from "./trip-cards";
import type {
	Card,
	CardId,
	CardSize,
	DraftCard,
	InsightReceipt,
	Made,
	PeriodView,
	Sheet,
} from "./types";

/**
 * Turns receipts into the dashboard of one month or one year: the paper
 * receipt that opens it, the cards beside that, and the list behind each.
 *
 * A card with nothing fair to say is left out and the next one moves up, so
 * none of them ever says "not enough data".
 */
export function buildPeriodView(
	receipts: readonly InsightReceipt[],
	key: string,
	today: number,
): PeriodView | null {
	const period = readPeriod(key);
	if (!period) return null;
	const scope = readScope(receipts, period, today);
	if (scope.here.length === 0) return null;

	const { slip, sheets } = makeSlip(scope);
	const cards = makeCards(scope, sheets);
	const keys = scope.isYear ? yearsOf(scope.months) : scope.months;
	const at = keys.indexOf(key);
	return {
		key,
		isYear: scope.isYear,
		prev: keys[at - 1] ?? null,
		next: keys[at + 1] ?? null,
		slip,
		cards,
		sheets,
	};
}

/** Small cards that stand two in a row, in the order they are offered. */
const SQUARES: readonly CardId[] = [
	"trips",
	"weekday",
	"rivals",
	"eggs",
	"price",
	"often",
	"smallest",
	"first",
	"gone",
];

function makeCards(scope: Scope, sheets: Record<string, Sheet>): Card[] {
	const drafts = new Map<CardId, DraftCard>();
	const keep = (made: Made) => {
		if (!made) return;
		drafts.set(made.card.id, made.card);
		if (made.sheet) sheets[made.card.id] = made.sheet;
	};

	const streak = streakCard(scope);
	const rivals = rivalsCard(scope, streak.names);
	const price = priceCard(scope);
	const priceName = price?.card.id === "price" ? [price.card.name] : [];
	for (const made of [
		streak.made,
		rivals.made,
		price,
		oftenCard(scope, streak.names, [...rivals.names, ...priceName]),
		tripsCard(scope),
		smallestCard(scope),
		biggestCard(scope),
		storesCard(scope),
		meatCard(scope),
		drinksCard(scope),
		eggsCard(scope),
		plantsCard(scope),
		nutsCard(scope),
		firstCard(scope),
		goneCard(scope),
		movesCard(scope),
		hintCard(scope),
	]) {
		keep(made);
	}

	const cards: Card[] = [];
	const place = (id: CardId, size: CardSize) => {
		const draft = drafts.get(id);
		if (!draft) return;
		drafts.delete(id);
		cards.push({ ...draft, size } as Card);
	};
	const squares = SQUARES.filter((id) => drafts.has(id));
	// A square left on its own stretches over the row.
	const placePair = () => {
		const pair = squares.splice(0, 2);
		for (const id of pair) place(id, pair.length > 1 ? "square" : "wide");
		if (pair.includes("smallest")) place("biggest", "wide");
	};

	placePair();
	place("meat", "wide");
	if (drafts.has("drinks") && squares.length > 1) {
		place("drinks", "tall");
		placePair();
	}
	place("drinks", "wide");
	place("stores", "wide");
	place("nuts", "wide");
	place("plants", "strip");
	place("streak", "wide");
	while (squares.length > 0) placePair();
	place("biggest", "wide");
	place("moves", "wide");
	place("hint", "strip");
	return cards;
}

/** Says why a page is short, and where there is more to see. */
function hintCard(scope: Scope): Made {
	const { before, here, isYear, isRunning, name, from, key, today } = scope;
	const say = (text: string, period?: string): Made => ({
		card: {
			id: "hint",
			says: text,
			...(period && { period, link: `See ${periodName(period, today)}` }),
		},
	});
	const start = here[0].day;
	if (before.length === 0) {
		return isYear && start > from + 31
			? say(`Receipts start in ${MONTH_NAMES[monthOf(start)]} ${key}.`)
			: say("More cards appear as receipts add up.");
	}
	if (here.length >= 4) return null;
	const months = [...new Set(before.map(({ day }) => monthKeyOf(day)))];
	const last = isYear ? yearsOf(months).at(-1) : months.at(-1);
	return isRunning
		? say(`${name} has just started.`, last)
		: isYear
			? null
			: say(`A short page: ${receiptCount(here.length)} in ${name}.`);
}
