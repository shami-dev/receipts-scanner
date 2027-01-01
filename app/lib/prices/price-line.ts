import { formatAmount } from "~/lib/format";
import { MONTH_NAMES, monthOf } from "~/lib/insights/period";
import { dayText, isOld, latest, percent } from "./rates";
import type { Article, Purchase, Thing } from "./types";

/** A price written beside its dot. */
interface Mark {
	x: number;
	y: number;
	price: string;
	side: "left" | "middle" | "right";
	isBelow: boolean;
}

/** One article's prices over the last year, as a line of steps to draw. */
export interface PriceLine {
	key: string;
	title: string;
	/** "+19%", "−17%", or nothing when it costs the same. */
	change: string;
	/** In a box of 100 by 100. */
	path: string;
	area: string;
	dots: { x: number; y: number; isLast: boolean }[];
	marks: Mark[];
	start: string;
	end: string;
	says: string;
}

/** Room at the sides for the first and last price, and above and below. */
const BOX = { left: 6, width: 86, top: 30, height: 38, flat: 54 };
/** Two prices written closer than this would run into each other. */
const MIDDLE = { from: 26, to: 74 };
/** From here on a change is one. */
const CHANGED = 0.005;

/** What was bought in the last year, oldest first. */
const recent = ({ purchases }: Article, today: number): Purchase[] =>
	purchases.filter(({ receipt: { day } }) => !isOld(day, today));

/** Two purchases at one price are no line yet. */
const tellsSomething = (list: readonly Purchase[]): boolean =>
	list.length > 2 || (list.length === 2 && list[0].full !== list[1].full);

/**
 * The ones bought most often, at most two of them, or the one in `store` when
 * that is what was asked for.
 */
export function priceLines(
	{ articles }: Thing,
	today: number,
	store?: string,
): PriceLine[] {
	const told = articles
		.filter(({ isUnweighed, isMixedUp }) => !isUnweighed && !isMixedUp)
		.map((article) => ({ article, list: recent(article, today) }))
		.filter(({ list }) => tellsSomething(list))
		.sort((a, b) => b.list.length - a.list.length);
	const asked = told.filter(({ article }) => article.store === store);
	return (asked.length > 0 ? asked.slice(0, 1) : told.slice(0, 2)).map(
		({ article, list }) => {
			const beside = articles.filter((other) => other.store === article.store);
			const title =
				beside.length > 1
					? `${article.store}, ${article.printed}`
					: article.store;
			return lineOf(title, article, list, today);
		},
	);
}

function lineOf(
	title: string,
	article: Article,
	list: readonly Purchase[],
	today: number,
): PriceLine {
	const first = list[0];
	const last = latest(article);
	const days = Math.max(1, last.receipt.day - first.receipt.day);
	const prices = list.map(({ full }) => full);
	const low = Math.min(...prices);
	const high = Math.max(...prices);
	const at = ({ receipt, full }: Purchase) => ({
		x: BOX.left + ((receipt.day - first.receipt.day) / days) * BOX.width,
		y:
			high === low
				? BOX.flat
				: BOX.top + ((high - full) / (high - low)) * BOX.height,
	});
	const path = `M0 ${at(first).y.toFixed(1)}${list
		.map(at)
		.map(({ x, y }) => `H${x.toFixed(1)}V${y.toFixed(1)}`)
		.join("")}H100`;
	const by = last.full / first.full - 1;
	const isChanged = Math.abs(by) >= CHANGED;
	const mark = (
		purchase: Purchase,
		side: Mark["side"],
		isBelow: boolean,
	): Mark => ({
		...at(purchase),
		price: formatAmount(purchase.full),
		side,
		isBelow,
	});
	const next = list.find(({ full }) => full !== first.full);
	const before = list.filter(({ full }) => full !== last.full).at(-1);
	// A peak in between that neither end shows.
	const peak = list.find(
		(purchase) =>
			purchase.full === high &&
			high > Math.max(first.full, last.full) * 1.02 &&
			at(purchase).x > MIDDLE.from &&
			at(purchase).x < MIDDLE.to,
	);
	const inMonth = ({ full, receipt }: Purchase) =>
		`${formatAmount(full)} in ${MONTH_NAMES[monthOf(receipt.day)]}`;
	return {
		key: `${article.store}|${article.plain}|${article.size}`,
		title,
		change: isChanged ? `${by > 0 ? "+" : "−"}${percent(by)}` : "",
		path,
		area: `${path}V100H0Z`,
		dots: list.map((purchase) => ({
			...at(purchase),
			isLast: purchase === last,
		})),
		marks: [
			...(isChanged
				? [mark(first, "left", next !== undefined && next.full > first.full)]
				: []),
			...(peak ? [mark(peak, "middle", false)] : []),
			mark(last, "right", before !== undefined && before.full > last.full),
		],
		start: dayText(first.receipt.day, today),
		end: dayText(last.receipt.day, today),
		says: isChanged
			? `${title}: ${inMonth(first)}, ${inMonth(last)}`
			: `${title}: ${inMonth(last)}, no change`,
	};
}
