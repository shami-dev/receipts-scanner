import { toDateInputValue } from "~/lib/receipt-draft";
import { transactionDateCalendarDay } from "~/lib/review-date-plausibility";

interface DatePlausibilityCueProps {
	/** The draft's current transaction date, as an ISO string. */
	transactionDate: string;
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
 * guess the right date, only the user reading the photo can. The one action
 * is dismissing it — for a genuinely old receipt, or a date near a timezone
 * boundary, the cue would otherwise reappear every time the draft re-renders.
 * Never blocks Save.
 */
export function DatePlausibilityCue({
	transactionDate,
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

	return (
		// Same `<output>` convention as `ReconciliationCue` — announced when it
		// appears, since it genuinely is the result of a check.
		<output className="block rounded-field border border-warning bg-warning/10 px-4 py-3.5">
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
