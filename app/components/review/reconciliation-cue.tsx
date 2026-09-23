import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { formatCurrency } from "~/lib/format";

interface ReconciliationCueProps {
	/** Net line total, in cents — what the "Lines add up to" field shows. */
	linesTotalCents: number;
	/** The receipt's printed total, in cents. */
	totalPaidCents: number;
	/**
	 * Cents already explained by items the reviewer removed this session
	 * (`ReceiptDraft.excludedCents`) — netted out of the gap shown below so a
	 * deletion doesn't get double-counted as a mismatch.
	 */
	excludedCents: number;
	currency: string;
	/** Append a blank line and scroll it into view. Only offered when a line looks missing. */
	onAddLine: () => void;
	/** Dismiss the cue for this gap — nothing is persisted. */
	onLeaveAsIs: () => void;
}

/**
 * The one red — well, amber — Gap in the review flow: the shared `total`
 * oracle, run live over the current draft, says the line items do not sum to
 * what was paid. Rendered inside `ReviewDetailsPanel` below the fields.
 *
 * The oracle's own failure message is developer-facing and quotes raw cents, so
 * this writes its own copy from the numbers. It never blocks the save — both
 * actions are ways to move on.
 */
export function ReconciliationCue({
	linesTotalCents,
	totalPaidCents,
	excludedCents,
	currency,
	onAddLine,
	onLeaveAsIs,
}: ReconciliationCueProps) {
	// Positive: the paper's total (netted against anything removed this
	// session) is above the lines, so a line looks missing. Negative: the
	// lines overshoot it.
	const gapCents = totalPaidCents - excludedCents - linesTotalCents;
	const lineLooksMissing = gapCents > 0;

	return (
		<Banner
			id="reconciliation-cue"
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="The items don't add up to the total paid"
			detail={
				<>
					The lines come to {formatCurrency(linesTotalCents, currency)}, but the
					receipt's total is {formatCurrency(totalPaidCents, currency)}
					{excludedCents > 0 && (
						<>
							{" "}
							(excluding {formatCurrency(excludedCents, currency)} from items
							you removed)
						</>
					)}{" "}
					— {formatCurrency(Math.abs(gapCents), currency)}{" "}
					{lineLooksMissing ? "more" : "less"}.{" "}
					{lineLooksMissing
						? "A line may be missing, or a price may be too low."
						: "A price may be too high, or an item may be listed twice."}
				</>
			}
			actions={
				<>
					{lineLooksMissing && (
						<button
							type="button"
							className="btn btn-outline btn-sm"
							onClick={onAddLine}
						>
							Add a missing line
						</button>
					)}
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={onLeaveAsIs}
					>
						Leave it — this is right
					</button>
				</>
			}
		/>
	);
}
