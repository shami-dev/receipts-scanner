import {
	type FoodKind,
	foodKey,
	foodKind,
	type NutKind,
	stripeColor,
} from "~/lib/foods";
import { describeCount } from "~/lib/format";
import {
	amountText,
	type Bought,
	kilos,
	listSheet,
	lowerFirst,
	type Measure,
	measure,
	packs,
	share,
	sum,
} from "./amounts";
import {
	boughtRows,
	filled,
	groupOf,
	productRows,
	purchaseRows,
	type Scope,
} from "./scope";
import type { Animal, Made } from "./types";

/** The cards about what was eaten and drunk. */

const ofKinds = (list: readonly Bought[], kinds: readonly FoodKind[]) =>
	list.filter(({ name }) => {
		const kind = foodKind(name);
		return kind !== null && kinds.includes(kind);
	});

/** Two neck and neck, or one ahead: how a race stands or ended. */
const standing = (
	{ isCurrent }: Scope,
	first: string,
	second: string,
	isTie: boolean,
): string =>
	isTie
		? `${first} and ${lowerFirst(second)} ${isCurrent ? "are level" : "tied"}`
		: `${first} ${isCurrent ? "leads" : "won"}`;

/* ---------- Meat and fish ---------- */

const LANES: { kind: FoodKind; label: string; animal: Animal }[] = [
	{ kind: "poultry", label: "Poultry", animal: "hen" },
	{ kind: "red-meat", label: "Red meat", animal: "cow" },
	{ kind: "red-fish", label: "Red fish", animal: "redfish" },
	{ kind: "white-fish", label: "White fish", animal: "whitefish" },
];

export function meatCard(scope: Scope): Made {
	const kinds = LANES.map(({ kind }) => kind);
	const now = ofKinds(scope.items, kinds);
	const then = scope.lastYear && ofKinds(scope.lastYear, kinds);
	const counting = measure(now, then ?? []);
	// "Won by 1.2 kg" needs a weight on every pack; pieces of meat don't add up.
	const isWeighed = counting.unit === "g";
	const count: Measure = isWeighed
		? counting
		: { ...counting, unit: "pack", of: (item) => item.packs };
	const lanes = LANES.map(({ kind, label, animal }) => ({
		label,
		animal,
		own: ofKinds(now, [kind]),
		value: sum(ofKinds(now, [kind]), count.of),
		before: sum(ofKinds(then ?? [], [kind]), count.of),
	}));
	if (lanes.filter(({ value }) => value > 0).length < 2 || now.length < 3) {
		return null;
	}
	const show = (value: number) =>
		value === 0 ? "none" : isWeighed ? kilos(value) : packs(value);

	const [first, second] = [...lanes].sort((a, b) => b.value - a.value);
	const lead = first.value - second.value;
	const [shift] = [...lanes].sort(
		(a, b) => Math.abs(b.value - b.before) - Math.abs(a.value - a.before),
	);
	const isTie = lead < (isWeighed ? 50 : 1);
	const leader = standing(scope, first.label, second.label, isTie);
	const change = Math.abs(shift.value - shift.before);
	const title =
		then && change >= (isWeighed ? 50 : 1)
			? `${shift.label} ${shift.value > shift.before ? "up" : "down"} ${show(change)} on ${scope.year - 1}`
			: isTie
				? leader
				: `${leader} by ${isWeighed ? amountText(lead, "g").replace(".0 ", " ") : packs(lead)}`;
	const longest = Math.max(
		...lanes.map(({ value, before }) => Math.max(value, before)),
	);
	return {
		sheet: {
			title: "Meat and fish",
			note: count.note,
			groups: filled(
				lanes.map(({ label, value, own }) => ({
					title: label,
					value: show(value),
					rows: boughtRows(scope, own),
				})),
			),
		},
		card: {
			id: "meat",
			says: `Meat and fish. ${title}. ${lanes.map(({ label, value }) => `${label} ${show(value)}`).join(", ")}`,
			title,
			before: then ? String(scope.year - 1) : "",
			lanes: lanes.map(({ animal, label, value, before }) => ({
				animal,
				label,
				value: show(value),
				share: share(value, longest),
				shareBefore: share(before, longest),
			})),
		},
	};
}

/* ---------- Drinks ---------- */

interface Drink {
	label: string;
	color: string;
	kinds: FoodKind[];
}

/** From the bottom of the glass up, darkest first, as the layers would settle. */
const DRINKS: Drink[] = [
	{ label: "Cola", color: "#6b3427", kinds: ["cola"] },
	{ label: "Wine", color: "#8e2f4c", kinds: ["wine"] },
	{ label: "Beer", color: "#e3a72f", kinds: ["beer"] },
	{ label: "Soft drinks", color: "#f57f5b", kinds: ["soft-drink"] },
	{ label: "Juice", color: "#ffa01f", kinds: ["juice"] },
	{ label: "Oat drink", color: "#d9b98c", kinds: ["oat-drink"] },
	{ label: "Plant drinks", color: "#cfe0b4", kinds: ["plant-drink"] },
	{ label: "Kefir", color: "#eaf0f8", kinds: ["kefir"] },
	{ label: "Milk", color: "#ffffff", kinds: ["milk"] },
	{ label: "Water", color: "#58c4ec", kinds: ["water"] },
];

/** Nobody buys tea by the litre, so these only join when packs are counted. */
const DRY_DRINKS: Drink[] = [
	{ label: "Coffee", color: "#6b4226", kinds: ["coffee"] },
	{ label: "Tea", color: "#c9862f", kinds: ["tea"] },
];

/** The glass has room for this many named layers. */
const MOST_LAYERS = 6;

export function drinksCard(scope: Scope): Made {
	const poured = (drinks: Drink[], of: Measure["of"]) =>
		drinks
			.map((drink) => {
				const own = ofKinds(scope.items, drink.kinds);
				return { ...drink, own, amount: sum(own, of) };
			})
			.filter(({ amount }) => amount > 0);

	const wet = ofKinds(
		scope.items,
		DRINKS.flatMap(({ kinds }) => kinds),
	);
	const counting = measure(wet);
	const inLitres =
		counting.unit === "ml" &&
		sum(wet, counting.of) >= 5000 &&
		poured(DRINKS, counting.of).length > 1;
	const all = inLitres
		? poured(DRINKS, counting.of)
		: poured([...DRY_DRINKS, ...DRINKS], (item) => item.packs);
	const total = sum(all, ({ amount }) => amount);
	if (all.length < 2 || total < 3) return null;

	const named = new Set(
		[...all]
			.sort((a, b) => b.amount - a.amount)
			.slice(0, all.length > MOST_LAYERS ? MOST_LAYERS - 1 : MOST_LAYERS),
	);
	const rest = all.filter((drink) => !named.has(drink));
	const layers = all.filter((drink) => named.has(drink));
	if (rest.length > 0) {
		layers.unshift({
			label: "Others",
			color: "#b7a6c9",
			kinds: [],
			own: rest.flatMap(({ own }) => own),
			amount: sum(rest, ({ amount }) => amount),
		});
	}

	const showsTenths =
		total < 100_000 && layers.some(({ amount }) => amount % 1000 !== 0);
	const show = (amount: number) =>
		inLitres ? (amount / 1000).toFixed(showsTenths ? 1 : 0) : String(amount);
	const totalText = show(total).replace(/\.0$/, "");
	const unit = inLitres ? "litres" : "packs";
	return {
		sheet: {
			title: `${totalText} ${unit} of drinks`,
			note: inLitres ? counting.note : "Counts packs, tea and coffee included.",
			groups: all
				.map(({ label, own, amount }) => ({
					title: label,
					value: inLitres ? amountText(amount, "ml") : packs(amount),
					rows: boughtRows(scope, own),
				}))
				.reverse(),
		},
		card: {
			id: "drinks",
			says: `${totalText} ${unit} of drinks: ${layers.map(({ label, amount }) => `${label} ${show(amount)}`).join(", ")}`,
			total: totalText,
			unit,
			layers: layers
				.map(({ label, color, amount }) => ({
					label,
					color,
					amount,
					value: show(amount),
				}))
				.reverse(),
		},
	};
}

/* ---------- Eggs ---------- */

const EGGS_A_HEN_LAYS_A_YEAR = 290;

export function eggsCard(scope: Scope): Made {
	const boxes = ofKinds(scope.items, ["egg"]);
	const counting = measure(boxes);
	// A box that doesn't say how many it holds would pass for one egg.
	if (counting.unit !== "piece") return null;
	const eggs = sum(boxes, counting.of);
	if (eggs < 6) return null;
	const title = `${eggs} eggs`;
	return {
		sheet: listSheet(
			title,
			"Adds up the eggs in every box.",
			purchaseRows(scope, boxes),
		),
		card: {
			id: "eggs",
			says: title,
			count: eggs,
			showHen: scope.isYear,
			note: scope.isYear ? hensNeeded(eggs) : "",
		},
	};
}

function hensNeeded(eggs: number): string {
	const hens = eggs / EGGS_A_HEN_LAYS_A_YEAR;
	const months = Math.round(hens * 12);
	if (hens * 12 < 1.5) {
		return `1 hen, ${describeCount(Math.max(1, Math.round(hens * 52)), "week")}`;
	}
	if (hens < 0.9) return `1 hen, ${months} months`;
	if (hens < 1.25) return "1 hen, all year";
	return `${Math.max(2, Math.round(hens))} hens, all year`;
}

/* ---------- Fruit and veg ---------- */

/** Order of the rainbow, starting at pink, with the pale ones last. */
function hueOrder(color: string): number {
	const value = Number.parseInt(color.slice(1), 16);
	const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255];
	const high = Math.max(r, g, b);
	const spread = high - Math.min(r, g, b);
	const step = spread || 1;
	const hue =
		high === r
			? (g - b) / step + 6
			: high === g
				? (b - r) / step + 2
				: (r - g) / step + 4;
	return (((hue % 6) + 0.9) % 6) + (spread < 60 && high > 180 ? 6 : 0);
}

export function plantsCard({ items }: Scope): Made {
	const plants = items.filter((item) => groupOf(item) === "fruit");
	const kinds = [...new Map(plants.map(({ name }) => [foodKey(name), name]))]
		.map(([, name]) => ({ name, color: stripeColor(name) }))
		.sort((a, b) => hueOrder(a.color) - hueOrder(b.color));
	if (kinds.length < 5) return null;
	const title = `${kinds.length} kinds of fruit and veg`;
	return {
		sheet: listSheet(title, "Every kind counts once.", productRows(plants)),
		card: {
			id: "plants",
			says: `${title}: ${kinds.map(({ name }) => name).join(", ")}`,
			count: kinds.length,
			stripes: kinds,
		},
	};
}

/* ---------- Nuts ---------- */

/** Each nut with the width it is drawn at, which decides how many fit a shelf. */
const NUTS: { kind: NutKind; label: string; width: number }[] = [
	{ kind: "peanut", label: "Peanut", width: 12.3 },
	{ kind: "almond", label: "Almond", width: 14.3 },
	{ kind: "walnut", label: "Walnut", width: 23 },
	{ kind: "cashew", label: "Cashew", width: 21.5 },
	{ kind: "pistachio", label: "Pistachio", width: 16.7 },
	{ kind: "pecan", label: "Pecan", width: 16 },
	{ kind: "hazelnut", label: "Hazelnut", width: 23 },
	{ kind: "macadamia", label: "Macadamia", width: 23 },
	{ kind: "brazilnut", label: "Brazil nut", width: 20 },
	{ kind: "chestnut", label: "Chestnut", width: 24 },
];
const SHELF_WIDTH = 138;
const JAR_WIDTH = 22;
const GAP = 2;

const isJar = ({ name }: Bought) => foodKey(name) === "peanut-butter";

export function nutsCard(scope: Scope): Made {
	const bowl = ofKinds(
		scope.items,
		NUTS.map(({ kind }) => kind),
	);
	const counting = measure(bowl);
	const isWeighed = counting.unit === "g";
	const of: Measure["of"] = isWeighed ? counting.of : (item) => item.packs;
	const nuts = NUTS.map((nut) => {
		const own = ofKinds(bowl, [nut.kind]);
		return {
			...nut,
			own,
			amount: sum(own, of),
			inJar: sum(own.filter(isJar), of),
		};
	})
		.filter(({ amount }) => amount > 0)
		.sort((a, b) => b.amount - a.amount)
		.slice(0, 5);
	if (nuts.length < 3) return null;
	const [first, second] = nuts;
	const isEnough = isWeighed
		? sum(nuts, ({ amount }) => amount) >= (scope.isYear ? 1000 : 500)
		: first.amount > second.amount;
	if (!isEnough) return null;

	const drawn = (amount: number, each: number) =>
		Math.max(1, Math.round(amount / each));
	const fits = (each: number) =>
		nuts.every(({ amount, width, inJar }) => {
			const count = drawn(amount, each);
			return (
				count * (width + GAP) - GAP + (inJar > 0 ? JAR_WIDTH : 0) <= SHELF_WIDTH
			);
		});
	const steps = isWeighed
		? [25, 50, 100, 200, 250, 500, 1000]
		: [1, 2, 3, 5, 10];
	const each = steps.find(fits) ?? steps[steps.length - 1];
	const show = (amount: number) =>
		isWeighed ? amountText(amount, "g") : packs(amount);

	const isTie = first.amount - second.amount < (isWeighed ? 25 : 1);
	const isJarNamed = !isTie && first.inJar > first.amount / 2;
	const title =
		standing(scope, first.label, second.label, isTie) +
		(isJarNamed ? ", thanks to peanut butter" : "");
	const oneNut = isWeighed
		? `${each} g`
		: each === 1
			? "one pack"
			: packs(each);
	const hasJar = nuts.some(({ inJar }) => inJar > 0);
	return {
		sheet: {
			title: "Nuts",
			note: isWeighed
				? counting.note
				: "Counts packs, because some sizes are missing.",
			groups: nuts.map(({ label, amount, own }) => ({
				title: label,
				value: show(amount),
				rows: boughtRows(scope, own),
			})),
		},
		card: {
			id: "nuts",
			says: `Nuts. ${title}. ${nuts.map(({ label, amount }) => `${label} ${show(amount)}`).join(", ")}`,
			title,
			note: `One nut is ${oneNut}${hasJar && !isJarNamed ? ", the jar is peanut butter" : ""}`,
			rows: nuts.map(({ label, kind, amount, inJar }) => {
				const count = drawn(amount, each);
				const jarred =
					inJar > 0
						? Math.max(1, Math.min(count, Math.round(inJar / each)))
						: 0;
				return {
					label,
					picture: kind,
					value: show(amount),
					loose: count - jarred,
					inJar: jarred,
				};
			}),
		},
	};
}
