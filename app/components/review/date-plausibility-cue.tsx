import { toDateInputValue } from "~/lib/receipt-draft";
import {
	type TransactionYearCheck,
	transactionDateCalendarDay,
} from "~/lib/review-date-plausibility";

interface DatePlausibilityCueProps {
	/** The draft's current transaction date, as an ISO string. */
	transactionDate: string;
	/**
	 * Whether the year is one a receipt could carry at all. Out of range, the
	 * save is refused rather than warned about — see `checkTransactionYear`.
	 */
	yearCheck: TransactionYearCheck;
	/** Dismiss the cue for this exact date — nothing is persisted. */
	onLeaveAsIs: () => void;
}

/**
 * Shown when the transaction date looks implausible — a model misread that
 * garbled the year is otherwise invisible, since the date field looks like
 * any other. See `checkTransactionDatePlausibility`
 * (`app/lib/review-date-plausibility.ts`) for what counts as implausible and
 * why the bounds are loose.
 *
 * Unlike `ReconciliationCue`, there is no "fix it" button: nothing here can
 * guess the right date, only the user reading the photo can.
 *
 * Two tiers, and they differ only in whether dismissing is on offer. A date
 * that merely looks wrong — a genuinely old receipt, or one near a timezone
 * boundary — warns in amber and can be waved through, or the cue would
 * reappear on every re-render. A year outside `2000 … now` is not a judgement
 * call but a misread, the action refuses to save it, and a dismiss button
 * would only lead to a failed Save; that tier is red, like the duplicate and
 * non-purchase cues, and names the range instead of offering a way past.
 */
export function DatePlausibilityCue({
	transactionDate,
	yearCheck,
	onLeaveAsIs,
}: DatePlausibilityCueProps) {
	// Reformat the ISO calendar digits straight to `dd.mm.yyyy` — no parse, no
	// timezone, no `Intl` (which drops the leading zeros on a year below 1000,
	// printing "27.08.309" for the very misread this cue exists to surface,
	// one character off from the zero-padded "0309" the native
	// `<input type="date">` shows right above it). `transactionDateCalendarDay`
	// stays as the validity guard.
	//
	// All-numeric, not a spelled-out month: this cue exists to be checked
	// against the Date field sitting right above it — a written-out month name
	// here ("19. March 2609") reads as a different fact instead of the same one
	// restated for confirmation.
	const calendarDay = transactionDateCalendarDay(transactionDate);
	const when = calendarDay
		? toDateInputValue(transactionDate).split("-").reverse().join(".")
		: transactionDate;

	if (!yearCheck.inRange) {
		return (
			<output
				id="date-plausibility-cue"
				tabIndex={-1}
				className="focus-ring block rounded-field border border-error bg-error/10 px-4 py-4"
			>
				<p className="text-sm font-medium">This date can&apos;t be saved</p>
				<p className="mt-1 max-w-prose text-xs text-base-content/70">
					We read the transaction date as {when}, which isn&apos;t a year a
					receipt can carry. Correct it to between {yearCheck.minYear} and{" "}
					{yearCheck.maxYear} to save this receipt.
				</p>
			</output>
		);
	}

	return (
		// Same `<output>` convention as `ReconciliationCue` — announced when it
		// appears, since it genuinely is the result of a check.
		<output
			id="date-plausibility-cue"
			tabIndex={-1}
			className="focus-ring block rounded-field border border-warning bg-warning/10 px-4 py-4"
		>
			<p className="text-sm font-medium">This date doesn&apos;t look right</p>
			<p className="mt-1 max-w-prose text-xs text-base-content/70">
				We read the transaction date as {when} — check it against the photo and
				correct it if it&apos;s wrong.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<button
					type="button"
					className="btn btn-ghost btn-xs"
					onClick={onLeaveAsIs}
				>
					Leave it — this is right
				</button>
			</div>
		</output>
	);
}
