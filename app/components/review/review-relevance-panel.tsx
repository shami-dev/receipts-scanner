import {
	describeNonPantryReceipt,
	RECEIPT_KIND_LABELS,
	type ReceiptKind,
} from "~/lib/receipt-relevance";

interface ReviewRelevancePanelProps {
	/** What Pass 2 judged this receipt to be. */
	receiptKind: ReceiptKind;
	/** Whether it currently counts towards the grocery insights. */
	pantryRelevant: boolean;
	/** How many lines are flagged as not groceries, out of how many. */
	flaggedItemCount: number;
	itemCount: number;
	onPantryRelevantChange: (pantryRelevant: boolean) => void;
	onDiscard: () => void;
	disabled: boolean;
}

/**
 * The receipt-level relevance control. Always rendered, in one of two tones:
 * warning when the receipt is not counted, quiet neutral otherwise. The design's
 * earlier draft hid it for grocery receipts — but the checkbox is the only way
 * to set the flag in either direction, so hiding it makes a grocery receipt
 * impossible to reclassify.
 *
 * The three properties the old banner had are kept: it never blocks the save,
 * the user has the last word over Pass 2, and it says what the consequence of
 * the flag is where the choice is made. Discard sits here as a small outlier
 * action (`btn-xs btn-outline`), not a peer of Save.
 */
export function ReviewRelevancePanel({
	receiptKind,
	pantryRelevant,
	flaggedItemCount,
	itemCount,
	onPantryRelevantChange,
	onDiscard,
	disabled,
}: ReviewRelevancePanelProps) {
	const warn = !pantryRelevant;

	const title = warn
		? "Not counted in your grocery insights"
		: "Counted in your grocery insights";

	const body = warn
		? `${describeNonPantryReceipt(receiptKind)} It's saved either way — this only decides whether it counts towards your grocery totals.`
		: "Read as a grocery shop. It's saved either way — this only decides whether it counts towards your grocery totals. Untick it if this was something else.";

	const hint = warn
		? "Saved, but left out of grocery totals"
		: flaggedItemCount > 0
			? `${flaggedItemCount} of ${itemCount} ${
					itemCount === 1 ? "line is" : "lines are"
				} marked as not groceries`
			: `Detected as: ${RECEIPT_KIND_LABELS[receiptKind]}`;

	return (
		<section
			className={`flex flex-col gap-3 rounded-box border px-5 py-4 ${
				warn ? "border-warning/45 bg-warning/10" : "border-base-300"
			}`}
			aria-labelledby="relevance-heading"
		>
			<div className="flex items-start gap-4">
				{warn && (
					<div className="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-warning/30" />
				)}
				<div className="grow">
					<p id="relevance-heading" className="text-sm font-medium">
						{title}
					</p>
					<p className="mt-1 max-w-3xl text-sm text-base-content/80">{body}</p>
				</div>
			</div>

			<div
				className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 ${
					warn ? "sm:pl-12" : ""
				}`}
			>
				<label className="flex cursor-pointer items-center gap-3">
					<input
						id="receipt-pantry-relevant"
						type="checkbox"
						className={`checkbox checkbox-sm ${warn ? "checkbox-warning" : ""}`}
						checked={pantryRelevant}
						onChange={(e) => onPantryRelevantChange(e.target.checked)}
					/>
					<span className="text-sm">
						Count this receipt in the grocery insights
					</span>
				</label>

				<div className="flex items-center gap-3">
					<span className="font-mono text-2xs text-base-content/70">
						{hint}
					</span>
					{warn && (
						<button
							type="button"
							id="discard-receipt"
							className="btn btn-outline btn-xs"
							onClick={onDiscard}
							disabled={disabled}
						>
							Discard this receipt
						</button>
					)}
				</div>
			</div>
		</section>
	);
}
