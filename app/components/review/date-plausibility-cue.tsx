import { formatDate } from "~/lib/format";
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
	// Built from the calendar digits, not parsed-then-reformatted-in-UTC — see
	// `transactionDateCalendarDay`'s own doc comment for why that would print
	// the wrong day in some timezones, one day out from the Date field right
	// above this cue.
	//
	// All-numeric, not a spelled-out month: this cue exists to be checked
	// against the Date field sitting right above it, and the native
	// `<input type="date">` renders in the browser's own numeric locale
	// format — a written-out month name here ("19. March 2609") reads as a
	// different fact instead of the same one restated for confirmation.
	const calendarDay = transactionDateCalendarDay(transactionDate);
	const when = calendarDay
		? formatDate(calendarDay, undefined, {
				day: "2-digit",
				month: "2-digit",
				year: "numeric",
			})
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
