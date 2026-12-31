import type { FoodPicture } from "~/lib/foods";

/* ---------- What goes in ---------- */

/** One line of a receipt, as the cards count it. */
export interface InsightItem {
	/** The product: "Bananas". Every brand of it shares the name. */
	name: string;
	/** What the receipt says, which tells brands and sizes apart. */
	printed: string;
	subcategoryId: string;
	/** False for what is no food at all. */
	isFood: boolean;
	/** How many packs, or 1 for something weighed at the till. */
	packs: number;
	/** What was paid for the line, after its discounts. */
	cents: number;
	/** What a line holds in all, or null when no size is known. */
	amount: Amount | null;
	/** Sold loose, by weight or volume. */
	isLoose: boolean;
	/** Sold by weight, and the receipt doesn't say how much it was. */
	isUnweighed: boolean;
	isOffer: boolean;
}

/** Whole grams, millilitres or pieces. */
export interface Amount {
	unit: "g" | "ml" | "piece";
	value: number;
}

export interface InsightReceipt {
	id: string;
	/** See `period.ts`. */
	day: number;
	/** The date as saved, in epoch ms, with the time when the receipt has one. */
	at: number;
	/** The chain, as it is shown: "Pingo Doce". */
	store: string;
	paidCents: number;
	depositCents: number;
	items: InsightItem[];
}

/* ---------- What comes out ---------- */

export interface PeriodView {
	key: string;
	isYear: boolean;
	prev: string | null;
	next: string | null;
	slip: Slip;
	cards: Card[];
	/** The list each card and slip row opens, by id. */
	sheets: Record<string, Sheet>;
}

export interface Slip {
	total: string;
	span: string;
	items: string;
	note: string;
	/** The bars in words. */
	says: string;
	bars: SlipBar[];
	rows: SlipRow[];
	/** The barcode at its foot: each group has as much ink as it had money. */
	code: { width: number; color: string }[];
}

export interface SlipBar {
	label: string;
	value: string;
	/** 0–1 of the tallest. */
	height: number;
	isTop: boolean;
	isLater: boolean;
	/** The month a year's bar opens, when it has receipts. */
	period?: string;
	says?: string;
}

export interface SlipRow {
	sheet: string;
	name: string;
	amount: string;
	/** Absent on a row that is no food group: "3 more", "Discounts". */
	color?: string;
}

export interface Sheet {
	title: string;
	note: string;
	groups: SheetGroup[];
}

export interface SheetGroup {
	title?: string;
	value?: string;
	rows: SheetRow[];
}

export interface SheetRow {
	name: string;
	detail?: string;
	value?: string;
	picture?: FoodPicture;
	color?: string;
	/** What a tap opens; a row with none of these is only text. */
	receiptId?: string;
	period?: string;
	sheet?: string;
}

/** `square` pairs up with the next one, `tall` stands beside two of them. */
export type CardSize = "square" | "wide" | "tall" | "strip";

interface CardOf<Id extends string> {
	id: Id;
	size: CardSize;
	/** The whole card in words, which is all a screen reader gets. */
	says: string;
}

export interface TripsCard extends CardOf<"trips"> {
	count: number;
	note: string;
	/** Monday first, with blanks before the 1st. */
	days: ("blank" | "shop" | "rest" | "later")[];
}

export interface WeekdayCard extends CardOf<"weekday"> {
	count: number;
	note: string;
	bars: { label: string; height: number; isTop: boolean }[];
}

export interface RivalsCard extends CardOf<"rivals"> {
	sides: {
		name: string;
		amount: string;
		color: string;
		picture: FoodPicture;
		share: number;
	}[];
}

export interface EggsCard extends CardOf<"eggs"> {
	count: number;
	/** The eggs themselves for a month; a year shows the hen that laid them. */
	showHen: boolean;
	note: string;
}

export interface PriceCard extends CardOf<"price"> {
	name: string;
	price: string;
	note: string;
	picture: FoodPicture;
	/** In a 144 × 36 box. */
	line: string;
	area: string;
}

export interface OftenCard extends CardOf<"often"> {
	name: string;
	count: number;
	trips: number;
	picture: FoodPicture;
	color: string;
	/** One per trip in a month, one per month in a year. */
	ticks: { height: number; isOn: boolean }[];
	isYear: boolean;
}

export interface SmallestCard extends CardOf<"smallest"> {
	total: string;
	store: string;
	date: string;
	items: string[];
	more: string;
}

export interface FirstCard extends CardOf<"first"> {
	items: { name: string; picture: FoodPicture }[];
}

export interface GoneCard extends CardOf<"gone"> {
	title: string;
	picture: FoodPicture;
	color: string;
	months: { label: string; isOn: boolean; isBlank: boolean }[];
}

export type Animal = "hen" | "cow" | "redfish" | "whitefish";

export interface MeatCard extends CardOf<"meat"> {
	title: string;
	/** The year the grey marks stand for, when there is one to compare with. */
	before: string;
	lanes: {
		animal: Animal;
		label: string;
		value: string;
		share: number;
		shareBefore: number;
	}[];
}

export interface DrinksCard extends CardOf<"drinks"> {
	total: string;
	unit: string;
	/** Top layer first. */
	layers: { label: string; value: string; amount: number; color: string }[];
}

export interface StoresCard extends CardOf<"stores"> {
	count: number;
	note: string;
	houses: { store: string; value: string; windows: number }[];
}

export interface NutsCard extends CardOf<"nuts"> {
	title: string;
	note: string;
	rows: {
		label: string;
		value: string;
		picture: FoodPicture;
		loose: number;
		inJar: number;
	}[];
}

export interface PlantsCard extends CardOf<"plants"> {
	count: number;
	stripes: { name: string; color: string }[];
}

export interface StreakCard extends CardOf<"streak"> {
	label: string;
	title: string;
	weeks: number;
	/** Whether next week could still add to it. */
	isOpen: boolean;
	picture: FoodPicture;
	color: string;
}

export interface BiggestCard extends CardOf<"biggest"> {
	title: string;
	papers: {
		total: string;
		store: string;
		date: string;
		height: number;
		parts: { cents: number; color: string }[];
	}[];
}

export interface MovesCard extends CardOf<"moves"> {
	title: string;
	rows: { name: string; change: string; picture: FoodPicture }[];
}

export interface HintCard extends CardOf<"hint"> {
	period?: string;
	link?: string;
}

export type Card =
	| TripsCard
	| WeekdayCard
	| RivalsCard
	| EggsCard
	| PriceCard
	| OftenCard
	| SmallestCard
	| FirstCard
	| GoneCard
	| MeatCard
	| DrinksCard
	| StoresCard
	| NutsCard
	| PlantsCard
	| StreakCard
	| BiggestCard
	| MovesCard
	| HintCard;

export type CardId = Card["id"];

type Unplaced<Placed> = Placed extends Card ? Omit<Placed, "size"> : never;

/** A card before the page decides how much room it gets. */
export type DraftCard = Unplaced<Card>;

export type Made = { card: DraftCard; sheet?: Sheet } | null;
