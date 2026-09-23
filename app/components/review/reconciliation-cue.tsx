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
			title="Items don't match the total"
			detail={
				<>
					Items come to {formatCurrency(linesTotalCents, currency)} —{" "}
					{formatCurrency(Math.abs(gapCents), currency)}{" "}
					{lineLooksMissing ? "less" : "more"} than the{" "}
					{formatCurrency(totalPaidCents, currency)} paid
					{excludedCents > 0 && (
						<>
							, minus the {formatCurrency(excludedCents, currency)} of items you
							removed
						</>
					)}
					.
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
					{/* Outline when it's the only action: a ghost button's label
					    sits a padding's width in from the text above it, which
					    reads as misaligned with nothing before it to anchor to. */}
					<button
						type="button"
						className={`btn btn-sm ${lineLooksMissing ? "btn-ghost" : "btn-outline"}`}
						onClick={onLeaveAsIs}
					>
						It's correct
					</button>
				</>
			}
		/>
	);
}
