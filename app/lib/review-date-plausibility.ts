import { describeCount } from "~/lib/format";
import type { ExtractedReceipt } from "~/lib/openai.server";
import { toDateInputValue } from "~/lib/receipt-draft";

/**
 * Whether a receipt's transaction date is even in the right neighbourhood.
 *
 * Nothing checks this anywhere else: `canonicalReceiptSchema`'s regex only
 * enforces the date's *shape* (`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}`), not
 * whether it makes sense — `"0309-01-01T00:00:00"` passes that fine. A model
 * misread that garbles the year is otherwise invisible: the review screen
 * shows the date field like any other, and once saved it silently misfiles
 * the receipt in every date-based view (the dashboard's monthly aggregates
 * included), not just this app's own duplicate checks.
 *
 * Deliberately not a reconciliation oracle (`app/lib/reconciliation.ts`) —
 * that module's `ReconciliationReceipt` carries no date at all, and giving it
 * one would mean editing `toReconciliationReceipt` in
 * `app/lib/extraction-schema.ts`, part of the frozen, hash-versioned
 * extraction contract shared with the bench. This has nothing to do with
 * extraction-accuracy scoring, so it stays a small, independent, app-only
 * check instead — review-time only, advisory, never a reason to block Save.
 */

export type DatePlausibility = {
	plausible: boolean;
	/**
	 * The date the receipt most likely printed, when the one read looks like
	 * its two-digit year and day the wrong way round — see
	 * {@link swappedYearAndDay}. `null` when there's no such reading; the
	 * date may still be implausible.
	 */
	suggestion: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far in the past a transaction date can sit before it looks wrong. */
const MAX_PAST_MS = 5 * 365 * DAY_MS; // ~5 years

/**
 * How old a date must be before its swapped reading is worth offering. A
 * receipt is usually uploaded within weeks of the shop; one dated more than a
 * year back, with a reading inside the last {@link SWAP_RECENT_MS}, is far
 * likelier a misread than an old receipt.
 */
const SWAP_MIN_AGE_MS = 365 * DAY_MS;

/** How recent the swapped reading must be for it to be offered. */
const SWAP_RECENT_MS = 60 * DAY_MS;

/**
 * How far in the future one can sit. Generous on purpose — this is a buffer
 * against timezone slop around midnight, not a strict "receipts can't be
 * dated tomorrow" rule.
 */
const MAX_FUTURE_MS = 2 * DAY_MS;

/**
 * Both bounds are deliberately loose. The two ways this can be wrong are not
 * symmetric: missing a genuinely bad date costs nothing — the receipt saves
 * exactly as it does today — while a false positive interrupts review over a
 * legitimate old receipt or a date read a few hours off across a timezone
 * boundary. Pick the threshold that's cheap to miss and expensive to
 * false-positive on.
 *
 * The one tighter case is a date with a likely misreading behind it: in the
 * future, or more than a year old, where swapping its year and day gives a
 * date in the last 60 days. That is implausible however recent the year,
 * because the cue then has a better date to offer.
 */
export function checkTransactionDatePlausibility(
	isoDate: string,
	now: Date = new Date(),
): DatePlausibility {
	const date = new Date(isoDate);
	if (Number.isNaN(date.getTime())) {
		return { plausible: false, suggestion: null };
	}

	const diffMs = now.getTime() - date.getTime();
	const inFuture = diffMs < -MAX_FUTURE_MS;
	if (inFuture || diffMs > SWAP_MIN_AGE_MS) {
		const suggestion = swappedYearAndDay(isoDate, now);
		if (suggestion !== null) return { plausible: false, suggestion };
	}
	if (inFuture || diffMs > MAX_PAST_MS) {
		return { plausible: false, suggestion: null };
	}

	return { plausible: true, suggestion: null };
}

/**
 * The same date with its year and day read the other way round, when that
 * reading falls in the last {@link SWAP_RECENT_MS} — otherwise `null`.
 *
 * Receipts print `yy-mm-dd` as often as `dd-mm-yy`, and a two-digit group can
 * be either. Read the wrong way, 20 Oct 2026 printed `26-10-20` comes back as
 * 26 Oct 2020, and 28 Sep 2026 printed `28-09-26` as 26 Sep 2028. Swapping
 * the year's last two digits with the day recovers the printed date; the new
 * year takes `now`'s century, and the month stays put. A swap that changes
 * nothing, or lands on a day the month doesn't have, is no reading at all.
 *
 * Built from the ISO string's own digits, for the reason
 * {@link transactionDateCalendarDay} gives; the time is kept as read.
 *
 * It can be wrong: a genuine receipt from more than a year back, dated the
 * 26th of a month that, swapped, lands in the last 60 days (26 Sep 2025 → 25
 * Sep 2026), is offered a swap it doesn't need. That's an amber cue and "It's
 * correct", rarely. From 2032 the year's last two digits are past any day of
 * the month, so the net stops catching anything — revisit before then.
 */
export function swappedYearAndDay(
	isoDate: string,
	now: Date = new Date(),
): string | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
	if (!match) return null;
	const [, yearText, monthText, dayText] = match;
	const year = Number(yearText);
	const month = Number(monthText);
	const day = Number(dayText);

	const swappedYear = Math.floor(now.getFullYear() / 100) * 100 + day;
	const swappedDay = year % 100;
	if (swappedYear === year && swappedDay === day) return null;

	const swapped = new Date(swappedYear, month - 1, swappedDay);
	if (
		swapped.getFullYear() !== swappedYear ||
		swapped.getMonth() !== month - 1 ||
		swapped.getDate() !== swappedDay
	) {
		return null;
	}

	const pad = (n: number) => String(n).padStart(2, "0");
	const suggestion = `${swappedYear}-${monthText}-${pad(swappedDay)}${isoDate.slice(10)}`;

	// Timed the way `checkTransactionDatePlausibility` times a date — the whole
	// instant, time included — so a date offered here never brings the cue
	// back once it is in the field.
	const ageMs = now.getTime() - new Date(suggestion).getTime();
	if (ageMs < -MAX_FUTURE_MS || ageMs > SWAP_RECENT_MS) return null;
	return suggestion;
}

/** A date read one way and put in the field the other way round. */
export interface DateSwap {
	/** The date as it was read. */
	read: string;
	/** The swapped reading the review form starts on. */
	suggested: string;
}

/**
 * The extraction to seed the review form with: the read date swapped for
 * {@link swappedYearAndDay}'s reading when there is one, and the swap itself
 * so the form can say what changed and offer the read date back.
 *
 * When the swap is on offer at all it is nearly always the printed date — a
 * year-old read beside a weeks-old reading — so the form starts on it and
 * the likely answer is "It's correct", not a correction. Seeding rather than
 * editing after mount keeps the draft clean: leaving untouched asks nothing.
 *
 * The cost, accepted: the rare genuine year-old receipt this misjudges (see
 * {@link swappedYearAndDay}) now saves the swapped date if the cue is
 * ignored, where it used to save the read one. The cue stays amber and
 * offers the read date back.
 */
export function seedWithDateSwap(
	extracted: ExtractedReceipt,
	now: Date = new Date(),
): { seed: ExtractedReceipt; swap: DateSwap | null } {
	const read = extracted.receipt.transactionDate;
	const { suggestion } = checkTransactionDatePlausibility(read, now);
	if (suggestion === null) return { seed: extracted, swap: null };
	return {
		seed: {
			...extracted,
			receipt: { ...extracted.receipt, transactionDate: suggestion },
		},
		swap: { read, suggested: suggestion },
	};
}

/**
 * Whether two transaction dates name the same calendar day. A pick in the
 * Date field comes back as noon UTC (`fromDateInputValue`), so the same day
 * re-picked is not the same string as the one read.
 */
export function onSameDay(a: string, b: string): boolean {
	return toDateInputValue(a) === toDateInputValue(b);
}

/**
 * The calendar day a transaction-date ISO string names, as a plain local
 * `Date` — or `null` when the string doesn't even have a `YYYY-MM-DD` prefix.
 *
 * Not `new Date(isoDate)` followed by formatting in UTC: an offset-less
 * string (what a fresh extraction always is — `extraction-schema.ts`'s regex
 * has no `Z` or offset in it) parses as *local* midnight, so formatting that
 * instant back out in UTC can print the day before it in any timezone ahead
 * of UTC. Building the `Date` from the digits directly, the way
 * `discard-dialog.tsx`'s `formatReceiptDate` does, means the printed day
 * always matches what `toDateInputValue` puts in the Date field right next
 * to it, whatever timezone the browser is in.
 */
export function transactionDateCalendarDay(isoDate: string): Date | null {
	const [y, m, d] = toDateInputValue(isoDate).split("-").map(Number);
	if (!y || !m || !d) return null;
	return new Date(y, m - 1, d);
}

/**
 * The ISO calendar digits straight to `dd/mm/yyyy` — no parse, no timezone, no
 * `Intl` (which drops the leading zeros on a year below 1000, printing
 * "27/08/309" for the very misread this cue exists to surface, one character
 * off from the zero-padded "0309" the native `<input type="date">` shows right
 * above it). `transactionDateCalendarDay` stays as the validity guard.
 *
 * All-numeric, not a spelled-out month: this cue exists to be checked against
 * the Date field sitting right above it — a written-out month name here
 * ("19 March 2609") reads as a different fact instead of the same one
 * restated for confirmation.
 */
export function numericDate(isoDate: string): string {
	return transactionDateCalendarDay(isoDate)
		? toDateInputValue(isoDate).split("-").reverse().join("/")
		: isoDate;
}

/** "27/12/2062 is in the future.": what is odd about a date, for its question. */
export function dateRemark(isoDate: string, now: Date = new Date()): string {
	const time = new Date(isoDate).getTime();
	if (Number.isNaN(time)) return "The scan couldn't read one.";
	const when = numericDate(isoDate);
	if (time > now.getTime()) return `${when} is in the future.`;
	const years = Math.floor((now.getTime() - time) / (365.25 * DAY_MS));
	return years < 1
		? `${when} is a while ago.`
		: `${when} is ${describeCount(years, "year")} ago.`;
}

/**
 * The earliest year a transaction date may name. Not a guess at when the user
 * started shopping — a floor under what could be a receipt at all, set where
 * no real one falls below it.
 */
export const MIN_TRANSACTION_YEAR = 2000;

/**
 * The `min` / `max` for the review Date input: 1 Jan of the floor year to
 * today, as local `YYYY-MM-DD`. Narrower than {@link checkTransactionYear}'s
 * ceiling (which carries the future grace) on purpose: the picker only offers
 * days that can already have happened, while the save-time check stays the
 * authority.
 */
export function transactionDateInputBounds(now: Date = new Date()): {
	min: string;
	max: string;
} {
	const pad = (n: number) => String(n).padStart(2, "0");
	return {
		min: `${MIN_TRANSACTION_YEAR}-01-01`,
		max: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
	};
}

export interface TransactionYearCheck {
	inRange: boolean;
	minYear: number;
	maxYear: number;
}

/**
 * The hard tier above {@link checkTransactionDatePlausibility}: is the year
 * one a receipt could carry at all?
 *
 * The soft check is advisory on purpose — its bounds are loose because a false
 * positive on a genuinely old receipt costs more than a miss, so it warns and
 * never blocks Save. That reasoning holds for a judgement call. It does not
 * hold for `0309`, which is not an old receipt but a misread year, and cannot
 * be one under any reading. There is no false positive to trade against, so
 * this tier refuses instead of asking.
 *
 * It matters because a saved date is not correctable anywhere: there is no
 * receipt-edit screen, so a garbled year that gets past review is in the
 * database until someone removes the row by hand — and until then it is the
 * earliest receipt on record, which is what the dashboard anchors "All time"
 * and the "By month" window to. One such row stretches All time across
 * centuries. Refusing the write is the only cheap place to stop that.
 *
 * Every year this refuses the soft check already flags: the floor sits decades
 * behind that check's five-year mark, and the ceiling carries exactly its
 * future grace. So the review cue is always on screen by the time this
 * applies — this tier turns that cue from a dismissible warning into a
 * correction the user has to make, rather than adding a cue of its own.
 *
 * The upper bound carries {@link MAX_FUTURE_MS}'s grace rather than reading
 * `now.getFullYear()` flat: on 31 December a receipt legitimately dated the
 * 1st of January sits in the next year, and refusing to save it would be
 * exactly the false positive the soft check's bounds exist to avoid.
 */
export function checkTransactionYear(
	isoDate: string,
	now: Date = new Date(),
): TransactionYearCheck {
	const maxYear = new Date(now.getTime() + MAX_FUTURE_MS).getFullYear();
	// The ISO string's own digits, not `new Date(...).getFullYear()`: the same
	// reason `transactionDateCalendarDay` reads them directly — an offset-less
	// string parses as local midnight, which can report the year before it in
	// a timezone ahead of UTC on 1 January.
	//
	// Matched against four literal digits before `Number` sees them, so what
	// this accepts never depends on how the bounds happen to be set: `Number`
	// reads `""` as 0 and `"-000"` as -0, both of which only fail today
	// because the floor sits above them. An anchored shape check fails those
	// closed on their own terms.
	const digits = toDateInputValue(isoDate).slice(0, 4);
	const year = /^\d{4}$/.test(digits) ? Number(digits) : Number.NaN;
	return {
		inRange:
			Number.isInteger(year) && year >= MIN_TRANSACTION_YEAR && year <= maxYear,
		minYear: MIN_TRANSACTION_YEAR,
		maxYear,
	};
}

/** What both the form and the action say when the year is out of range. */
export function transactionYearMessage(check: TransactionYearCheck): string {
	return `Enter a transaction date between ${check.minYear} and ${check.maxYear}`;
}

/**
 * How the receipt summary should show the date, read off the cue that is
 * showing rather than judged a second time: `error` while the date can't be
 * saved, `warning` while it only looks wrong (until "It's correct" hides the
 * cue), `ok` otherwise.
 */
export type SummaryDateStatus = "ok" | "warning" | "error";

export function summaryDateStatus(
	/** Either date cue — the plausibility one or the swap one. */
	showDateCue: boolean,
	yearCheck: TransactionYearCheck,
): SummaryDateStatus {
	if (!yearCheck.inRange) return "error";
	return showDateCue ? "warning" : "ok";
}
