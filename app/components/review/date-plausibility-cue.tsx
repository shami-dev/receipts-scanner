import { WarningIcon, XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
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
	/**
	 * The date read with its year and day swapped, when that gives a recent
	 * one — `checkTransactionDatePlausibility`'s `suggestion`.
	 */
	suggestion: string | null;
	/** Puts `suggestion` in the Date field. */
	onUseSuggestion: (isoDate: string) => void;
	/** Dismiss the cue for this exact date — nothing is persisted. */
	onLeaveAsIs: () => void;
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
function numericDate(isoDate: string): string {
	return transactionDateCalendarDay(isoDate)
		? toDateInputValue(isoDate).split("-").reverse().join("/")
		: isoDate;
}

/**
 * Shown when the transaction date looks implausible — a model misread that
 * garbled the year is otherwise invisible, since the date field looks like
 * any other. See `checkTransactionDatePlausibility`
 * (`app/lib/review-date-plausibility.ts`) for what counts as implausible and
 * why the bounds are loose.
 *
 * Mostly there is no "fix it" action, unlike the totals check
 * (`ReviewTotalsFooter`): only the user reading the photo knows the right
 * date. The exception is a date whose year and day look read the wrong way
 * round (`swappedYearAndDay`) — then the swapped date is offered as a button
 * beside the cue's own way out, and the photo is still the judge.
 *
 * Two tiers, and they differ only in whether dismissing is on offer. A date
 * that merely looks wrong — a genuinely old receipt, or one near a timezone
 * boundary — warns in amber and can be waved through, or the cue would
 * reappear on every re-render. A year outside `2000 … now` is not a judgement
 * call but a misread, the action refuses to save it, and a dismiss action
 * would only lead to a failed Save; that tier is `danger` — the one review
 * cue that is, since `danger` means "can't save" and every other cue (the
 * duplicate and non-purchase ones included) only warns — and names the range
 * instead of offering a way past.
 */
export function DatePlausibilityCue({
	transactionDate,
	yearCheck,
	suggestion,
	onUseSuggestion,
	onLeaveAsIs,
}: DatePlausibilityCueProps) {
	const when = numericDate(transactionDate);
	const suggested = suggestion === null ? null : numericDate(suggestion);
	const suggestionButton = suggestion !== null && (
		<button
			type="button"
			className="btn btn-outline btn-sm"
			onClick={() => onUseSuggestion(suggestion)}
		>
			Use {suggested}
		</button>
	);

	if (!yearCheck.inRange) {
		return (
			<Banner
				tone="danger"
				icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
				title="This date can't be saved"
				detail={
					<>
						We read the transaction date as {when}, which isn&apos;t a year a
						receipt can carry. Enter a date between {yearCheck.minYear} and{" "}
						{yearCheck.maxYear} to save this receipt.
						{suggested && (
							<> With the day and year swapped, it would be {suggested}.</>
						)}
					</>
				}
				actions={suggestionButton || undefined}
			/>
		);
	}

	return (
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="This date doesn't look right"
			detail={
				suggested ? (
					<>
						We read the transaction date as {when}. With the day and year
						swapped, it would be {suggested} — check it against the photo.
					</>
				) : (
					<>
						We read the transaction date as {when} — check it against the photo
						and correct it if it&apos;s wrong.
					</>
				)
			}
			actions={
				<>
					{suggestionButton}
					<button
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onLeaveAsIs}
					>
						It's correct
					</button>
				</>
			}
		/>
	);
}
