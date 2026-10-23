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

export type DatePlausibility = { plausible: boolean };

/** How far in the past a transaction date can sit before it looks wrong. */
const MAX_PAST_MS = 5 * 365 * 24 * 60 * 60 * 1000; // ~5 years

/**
 * How far in the future one can sit. Generous on purpose — this is a buffer
 * against timezone slop around midnight, not a strict "receipts can't be
 * dated tomorrow" rule.
 */
const MAX_FUTURE_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

/**
 * Both bounds are deliberately loose. The two ways this can be wrong are not
 * symmetric: missing a genuinely bad date costs nothing — the receipt saves
 * exactly as it does today — while a false positive interrupts review over a
 * legitimate old receipt or a date read a few hours off across a timezone
 * boundary. Pick the threshold that's cheap to miss and expensive to
 * false-positive on.
 */
export function checkTransactionDatePlausibility(
	isoDate: string,
	now: Date = new Date(),
): DatePlausibility {
	const date = new Date(isoDate);
	if (Number.isNaN(date.getTime())) {
		return { plausible: false };
	}

	const diffMs = now.getTime() - date.getTime();
	if (diffMs > MAX_PAST_MS || diffMs < -MAX_FUTURE_MS) {
		return { plausible: false };
	}

	return { plausible: true };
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
	showDateCue: boolean,
	yearCheck: TransactionYearCheck,
): SummaryDateStatus {
	if (!yearCheck.inRange) return "error";
	return showDateCue ? "warning" : "ok";
}
