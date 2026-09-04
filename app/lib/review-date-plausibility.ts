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
 * boundary. Same reasoning as `NEAR_DUPLICATE_MAX_DISTANCE` in
 * `app/lib/perceptual-hash.ts`: pick the threshold that's cheap to miss and
 * expensive to false-positive on.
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
