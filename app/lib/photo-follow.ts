/**
 * Where the photo of a receipt has to be so that the item being read is in
 * view, worked out rather than known: the scan says what each line says, not
 * where it is.
 *
 * What there is instead: the edges of the paper (`paper-bounds.ts`), and how
 * many lines an item takes on it. Two numbers of a store turn those into a
 * place, both as a share of the paper's width, which a receipt printer keeps
 * the same on every roll: how far down the first item is (`head`), and from one
 * line to the next (`pitch`). They are measured on photos. Where they aren't
 * known, or don't fit the paper on the photo (`fitsPaper`), the photo stays
 * where it is put: a wrong place is worse than none.
 *
 * Everything here is numbers in pixels, so it can be tested without a page.
 * `photo-follower.ts` measures the page and moves the photo.
 */

import type { PrintedRow } from "~/lib/paper-bounds";
import type { ReceiptDraft } from "~/lib/receipt-draft";
import { isMeasuredUnit } from "~/lib/reconciliation";

/* ---------- How a store prints ---------- */

/** How a store prints its receipts, in shares of the paper's width. */
export interface PrintHabit {
	/** From the top of the paper to the first item. */
	head: number;
	/** From one line to the next. */
	pitch: number;
	/** Whether it has been measured, and isn't a guess. */
	isKnown: boolean;
	/** Where the prices of the items are, for a store whose lines can't be counted:
	 * from side to side, and how far down they start at the earliest. */
	prices?: { left: number; right: number; from: number };
	/** The line last corrected, and how far down it was. */
	last?: { line: number; down: number };
}

const FIRST_GUESS: PrintHabit = { head: 1, pitch: 0.055, isKnown: false };

/** Measured on photos, by chain (`chainKeyOf`). */
const MEASURED: ReadonlyMap<string, PrintHabit> = new Map([
	["mercadona", { head: 1.33, pitch: 0.0565, isKnown: true }],
	// From the PDFs of its app. Each department has a heading, which the scan
	// doesn't keep, and the top is a line longer in some stores.
	[
		"continente",
		{
			head: 0.5925,
			pitch: 0.0331,
			isKnown: false,
			prices: { left: 0.9, right: 0.962, from: 0.55 },
		},
	],
	// Made up, in the demo (`demo-picture.server.ts`). Its other stores are left
	// out, to show a photo that stays where it is put.
	["larkmoor market", { head: 1, pitch: 0.055, isKnown: true }],
]);

/** What is known of how a chain prints. */
export const printHabitOf = (chainKey: string): PrintHabit =>
	MEASURED.get(chainKey) ?? FIRST_GUESS;

/* ---------- Lines ---------- */

/** The middle of each item on the paper, and of the total, in lines from the first item. */
export interface PrintedLines {
	items: ReadonlyMap<number, number>;
	total: number;
}

/** Chains that print "2 YOGURT 1.50" on one line, where others take two. */
const COUNTS_IN_LINE: ReadonlySet<string> = new Set(["mercadona"]);

/**
 * Counts the lines of a receipt as it was scanned, by item id. Not as it was
 * edited: removing an item doesn't take it off the photo.
 *
 * An item takes one line, one more for a weight or a number of pieces, and one
 * more for a discount.
 */
export function printedLines(
	{ items, depositCents }: ReceiptDraft,
	chainKey: string,
): PrintedLines {
	const countsInLine = COUNTS_IN_LINE.has(chainKey);
	const places = new Map<number, number>();
	let line = 0;
	for (const { id, item } of items) {
		const hasCount =
			isMeasuredUnit(item.unit) ||
			(!countsInLine && (item.quantity ?? 1) !== 1);
		const tall = 1 + (hasCount ? 1 : 0) + (item.discountCents > 0 ? 1 : 0);
		places.set(id, line + (tall - 1) / 2);
		line += tall;
	}
	return { items: places, total: line + (depositCents === 0 ? 0 : 1) + 0.1 };
}

/** The total is printed this much larger than the prices above it. */
const TOTAL_TALLER = 1.25;
/** From the subtotal down to the total, in lines. */
const TOTALS = 5;

/**
 * The same as `printedLines`, from where the prices are on the paper
 * (`findRows`): one for each item down to the subtotal, which is larger. Null
 * when they aren't as many as the items, as then one is taken for another.
 */
export function linesAtPrices(
	{ items }: PrintedLines,
	rows: readonly PrintedRow[],
	{ head, pitch, prices }: PrintHabit,
): PrintedLines | null {
	if (!prices || items.size === 0) return null;
	const below = rows.filter(({ middle }) => middle >= prices.from);
	if (below.length <= items.size) return null;
	const usual = below[0].tall * TOTAL_TALLER;
	const end = below.findIndex(({ tall }) => tall > usual);
	if (end !== items.size) return null;
	const lineAt = ({ middle }: PrintedRow) => (middle - head) / pitch;
	const subtotal = lineAt(below[end]);
	const total = below
		.filter((row) => row.tall > usual && lineAt(row) - subtotal < TOTALS)
		.at(-1);
	return {
		items: new Map(
			[...items.keys()].map((id, index) => [id, lineAt(below[index])]),
		),
		total: total ? lineAt(total) : subtotal,
	};
}

/* ---------- The paper ---------- */

/** The receipt on the photo as shown, in pixels from the photo's top. */
export interface Paper {
	top: number;
	width: number;
}

/**
 * Whether the lines end where the paper has room for them. They don't on a
 * photo of half a receipt, a folded one, or one taken at an angle.
 */
export function fitsPaper(
	{ total }: PrintedLines,
	paper: Paper & { bottom: number },
	habit: PrintHabit,
): boolean {
	const end = downTo(total, paper, habit);
	const share = (end - paper.top) / (paper.bottom - paper.top);
	return share > LEAST_FILLED && share < 1;
}
/** The items and what is above them take at least this share of the paper. */
const LEAST_FILLED = 0.35;

const lineHeight = (paper: Paper, habit: PrintHabit): number =>
	habit.pitch * paper.width;

/** How far down the photo a line is. */
export const downTo = (line: number, paper: Paper, habit: PrintHabit): number =>
	paper.top + habit.head * paper.width + line * lineHeight(paper, habit);

/** How tall the photo has to be shown to have a whole receipt's lines on it. */
export const heightOfLines = (
	{ total }: PrintedLines,
	paper: Paper,
	habit: PrintHabit,
): number => (total + (habit.isKnown ? 6 : 10)) * lineHeight(paper, habit);

/* ---------- Following ---------- */

/** A row of the page that is on the photo too, from the first item to the total. */
export interface Stop {
	key: string;
	/** The middle and the lower edge of the row, from the top of the window. */
	middle: number;
	bottom: number;
	/** Where it is on the photo (`downTo`). */
	down: number;
}

export interface Shift {
	/** Where the photo's top goes, from the top of its frame. */
	top: number;
	/** The place on the photo that is being read. */
	down: number;
	/** The row being read, or null at the top of the page, before any is. */
	now: string | null;
	/** The highest and the lowest the photo can go. */
	least: number;
	most: number;
}

export const clamp = (value: number, least: number, most: number): number =>
	Math.max(least, Math.min(most, value));

/** The place on the photo that goes with a height in the window. */
function downAt(height: number, stops: readonly Stop[]): number {
	const next = stops.findIndex(({ middle }) => middle >= height);
	if (next === 0) return stops[0].down;
	if (next === -1) return stops[stops.length - 1].down;
	const [a, b] = [stops[next - 1], stops[next]];
	const share = (height - a.middle) / (b.middle - a.middle || 1);
	return a.down + (b.down - a.down) * share;
}

interface Scrolled {
	/** How far the page is scrolled, and how far it can still go. */
	scrolled: number;
	toGo: number;
}

/** Below the strip, the height at which a row is being read. */
const READING_GAP = 54;
/** The scroll a row needs to have its turn on a page too short to pass them all. */
const MIN_SCROLL_PER_ROW = 22;

/**
 * Which height of the window is being read when the items pass under a strip.
 *
 * It is the row right below the strip. The last rows can't be scrolled that far
 * up, so towards the end of the page the reading height comes down to meet the
 * total. On a page that barely scrolls it goes through all of them on the way.
 */
function readingHeight(
	strip: number,
	stops: readonly Stop[],
	{ scrolled, toGo }: Scrolled,
): number | null {
	const first = stops[0].middle;
	const last = stops[stops.length - 1].middle;
	const below = strip + READING_GAP;
	const walk = Math.max(0, last - toGo - below);
	const run = toGo - first + below;
	if (run >= walk) {
		return first > below
			? null
			: below + walk * clamp(1 - toGo / (walk || 1), 0, 1);
	}
	const span = Math.max(run, MIN_SCROLL_PER_ROW * stops.length);
	const passed = span - toGo;
	return passed > 0 && scrolled >= passed
		? first + ((last - first) * passed) / span
		: null;
}

export interface StripPage extends Scrolled {
	/** How tall the photo is, and the frame it starts out in. */
	photo: number;
	frame: number;
	/** What stays of the frame once scrolled, and how much is gone already. */
	strip: number;
	hidden: number;
	stops: readonly Stop[];
	/** The row someone opened, while it is in view. */
	open: { key: string; down: number } | null;
	/** One line. */
	line: number;
}

/** The photo above the items, which shrinks to a strip as they pass under it. */
export function followAbove(page: StripPage): Shift {
	const { photo, frame, strip, hidden, stops, open, line } = page;
	const lead = 3.6 * line;
	const least = frame - photo;
	const rest = least >= 0 ? least / 2 : clamp(lead - stops[0].down, least, 0);

	const height = readingHeight(strip, stops, page);
	const read =
		height === null
			? undefined
			: (stops.find(({ bottom }) => bottom > height) ?? stops.at(-1));
	const down =
		open?.down ?? (height === null ? stops[0].down : downAt(height, stops));
	const inView = frame - hidden;
	return {
		top:
			least >= 0
				? rest
				: clamp(hidden + Math.min(lead, inView / 2) - down, least, hidden),
		down,
		now: open?.key ?? read?.key ?? null,
		least,
		most: hidden,
	};
}

export interface BesidePage extends Scrolled {
	photo: number;
	frame: number;
	/** The window's height. */
	screen: number;
	stops: readonly Stop[];
	/** The row someone opened or points at. */
	at: { key: string; down: number } | null;
}

/** The photo beside the items, which follows the pointer and the scrolling. */
export function followBeside(page: BesidePage): Shift {
	const { photo, frame, screen, stops, at, scrolled, toGo } = page;
	const height = screen * 0.4;
	const walk = Math.max(0, stops[stops.length - 1].middle - toGo - height);
	const read = height + walk * clamp(1 - toGo / Math.max(1, walk), 0, 1);
	const down = at?.down ?? downAt(read, stops);
	const least = Math.min(0, frame - photo);
	return {
		top: clamp(frame * 0.42 - down, least, 0),
		down,
		now: at?.key ?? (scrolled > 60 ? "" : null),
		least,
		most: 0,
	};
}

/* ---------- Dragging ---------- */

/** Lines. Less than this is a finger that didn't hold still. */
const NOT_A_MOVE = 0.2;
/** Lines. More than this is a look around, and not a correction. */
const LOOK_AROUND = 4.5;
/** Two corrections this many lines apart also tell the distance between lines. */
const FAR_APART = 5;
const MOST_PITCH_CHANGE = 0.08;

/**
 * What to make of a photo dragged `by` pixels from where it was put: null for
 * nothing at all, `look` for a look around, or the habit put right.
 */
export function afterDrag(
	by: number,
	{ down, now }: Pick<Shift, "down" | "now">,
	paper: Paper,
	habit: PrintHabit,
): PrintHabit | "look" | null {
	const { width } = paper;
	const moved = Math.abs(by) / lineHeight(paper, habit);
	if (moved < NOT_A_MOVE) return null;
	if (moved > LOOK_AROUND || now === null) return "look";
	const line = (down - downTo(0, paper, habit)) / lineHeight(paper, habit);
	const place = (down - by - paper.top) / width;
	const { last } = habit;
	const pitch =
		last && Math.abs(last.line - line) >= FAR_APART
			? clamp(
					(place - last.down) / (line - last.line),
					habit.pitch * (1 - MOST_PITCH_CHANGE),
					habit.pitch * (1 + MOST_PITCH_CHANGE),
				)
			: habit.pitch;
	return {
		head: place - line * pitch,
		pitch,
		isKnown: true,
		last: { line, down: place },
	};
}
