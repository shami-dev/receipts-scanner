import { formatCurrency } from "~/lib/format";
import { type Bought, dotted, median, newestFirst } from "./amounts";
import { dayMonth, MONTH_NAMES, monthOf, shortMonth, yearOf } from "./period";
import { isKnownFood, pictureOf, type Scope } from "./scope";
import type { Made, SheetRow } from "./types";

/**
 * The biggest price change on something that was bought in the period, and only
 * where it is one: the same product, brand, size and store, at full price,
 * within a year.
 */

/** Two of these are the same thing on the same shelf. */
const shelfKey = (item: Bought): string =>
	[
		item.name,
		item.printed.trim().toUpperCase(),
		item.store,
		item.isLoose ? "loose" : (sizeOfPack(item) ?? ""),
	].join("|");

const sizeOfPack = ({ amount, packs }: Bought): number | null =>
	amount === null ? null : Math.round(amount.value / packs);

/** Per kg or litre for what is sold loose, per pack for the rest. */
const unitPrice = (item: Bought): number =>
	Math.round(
		item.isLoose && item.amount
			? (item.cents / item.amount.value) * 1000
			: item.cents / item.packs,
	);

interface Priced {
	day: number;
	cents: number;
	item: Bought;
}

interface Move {
	at: Priced[];
	/** What the change came to on one purchase, in cents. */
	weight: number;
	change: number;
}

/**
 * The prices one shelf had, oldest first. Two packs sold as one line cost a
 * whole multiple of the usual price, and are brought back to one.
 */
function pricesOf(list: readonly Bought[]): Priced[] {
	const usual = median(list.map(unitPrice));
	return list.map((item) => {
		const price = unitPrice(item);
		const packs = Math.round(price / usual);
		const isMultiple = packs > 1 && Math.abs(price / usual / packs - 1) < 0.03;
		return {
			item,
			day: item.day,
			cents: isMultiple ? Math.round(price / packs) : price,
		};
	});
}

/** Whether the prices could be those of different things under one name. */
function areMixedUp(at: readonly Priced[]): boolean {
	const prices = new Set(at.map(({ cents }) => cents)).size;
	// No size, and a new price nearly every time: sold by weight, and the
	// receipt doesn't say so.
	if (at[0].item.amount === null && prices > 1 + at.length / 3) return true;
	return at.some(
		({ day, cents }, index) =>
			index > 0 &&
			day === at[index - 1].day &&
			Math.abs(cents - at[index - 1].cents) > 2,
	);
}

function biggestMove(scope: Scope): Move | null {
	const { items, all, isYear, from, until } = scope;
	const earliest = isYear ? from - 60 : until - 365;
	const byShelf = new Map<string, Bought[]>();
	for (const item of items) {
		if (isKnownFood(item)) byShelf.set(shelfKey(item), []);
	}
	for (const item of all) {
		if (item.isOffer || item.isUnweighed || item.day <= earliest) continue;
		if (item.cents <= 0 || (item.isLoose && !item.amount)) continue;
		byShelf.get(shelfKey(item))?.push(item);
	}

	let best: Move | null = null;
	for (const list of byShelf.values()) {
		if (list.length < 3) continue;
		const at = pricesOf(list);
		const firstHere = at.findIndex(({ day }) => day >= from);
		if (firstHere < 0 || (firstHere === 0 && !isYear)) continue;
		if (areMixedUp(at)) continue;
		const start = at[Math.max(0, firstHere - 1)];
		const end = at[at.length - 1];
		const change = end.cents - start.cents;
		const amounts = list.map(({ amount }) => amount?.value ?? 0);
		const weight =
			Math.abs(change) * (end.item.isLoose ? median(amounts) / 1000 : 1);
		if (Math.abs(change) < 10 || Math.abs(change) / start.cents < 0.03)
			continue;
		if (!best || weight > best.weight) best = { at, weight, change };
	}
	return best;
}

/** The line steps from the first price to now, and runs on under the picture. */
const LINE_WIDTH = 90;
const BOX = { width: 144, height: 36, edge: 118 };

export function priceCard(scope: Scope): Made {
	const move = biggestMove(scope);
	if (!move) return null;
	const { at, change } = move;
	const { item, cents: now } = at[at.length - 1];
	const { name } = item;
	const old = at.filter(({ cents }) => cents !== now).at(-1) ?? at[0];

	const oldYear = yearOf(old.day);
	const oldMonth = monthOf(old.day);
	const since = scope.isYear
		? `in ${scope.key}`
		: old.day >= scope.from
			? `in ${scope.name}`
			: `since ${oldYear === scope.year ? MONTH_NAMES[oldMonth] : `${shortMonth(oldMonth)} ${oldYear}`}`;
	const per = item.isLoose
		? ` a ${item.amount?.unit === "ml" ? "litre" : "kilo"}`
		: "";
	const note = `${change > 0 ? "Up" : "Down"} ${formatCurrency(Math.abs(change))}${per} ${since}`;

	const first = at[0].day;
	const days = Math.max(1, at[at.length - 1].day - first);
	const prices = at.map(({ cents }) => cents);
	const range = Math.max(...prices) - Math.min(...prices);
	const x = (day: number) => (((day - first) / days) * LINE_WIDTH).toFixed(1);
	const y = (cents: number) => (18 + ((now - cents) / range) * 12).toFixed(1);
	const line = `M0 ${y(at[0].cents)}${at
		.slice(1)
		.map(({ day, cents }) => `H${x(day)}V${y(cents)}`)
		.join("")}H${BOX.edge}`;

	const compared = new Set(at.map((priced) => priced.item));
	const leftOut = scope.all.filter(
		(other) =>
			other.name === name && other.day >= first && !compared.has(other),
	);
	const row = (other: Bought, cents: number, detail: string): SheetRow => ({
		name: `${dayMonth(other.day)} ${yearOf(other.day)}`,
		detail,
		value: formatCurrency(cents),
		receiptId: other.receiptId,
	});
	const price = formatCurrency(now);
	return {
		sheet: {
			title: `${name} ${price}`,
			note: item.isLoose
				? `Price${per.replace(" a ", " for a ")}, same product and store, at full price.`
				: "Same product, brand, size and store, at full price.",
			groups: [
				{
					title: "Compared",
					rows: newestFirst(at).map((priced) =>
						row(
							priced.item,
							priced.cents,
							dotted(priced.item.printed, priced.item.store),
						),
					),
				},
				...(leftOut.length > 0
					? [
							{
								title: "Left out",
								rows: newestFirst(leftOut).map((other) =>
									row(other, unitPrice(other), whyLeftOut(other, item)),
								),
							},
						]
					: []),
			],
		},
		card: {
			id: "price",
			says: `${name} ${price}. ${note}`,
			name,
			price,
			note,
			picture: pictureOf(item),
			line,
			area: `${line}H${BOX.width}V${BOX.height}H0Z`,
		},
	};
}

function whyLeftOut(other: Bought, item: Bought): string {
	if (other.isOffer) return "On offer";
	if (other.isUnweighed) return "Weight not printed";
	if (other.store !== item.store) return `Another store, ${other.store}`;
	if (other.printed !== item.printed) return other.printed;
	return "Another size";
}
