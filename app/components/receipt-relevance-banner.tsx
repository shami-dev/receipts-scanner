import {
	describeNonPantryReceipt,
	RECEIPT_KIND_LABELS,
	type ReceiptKind,
} from "~/lib/receipt-relevance";

interface ReceiptRelevanceBannerProps {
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
 * The receipt-level relevance control, and the warning when Pass 2 thinks this
 * is not a grocery receipt at all.
 *
 * Three properties this deliberately has:
 *
 * - **It never blocks the save.** An accidental restaurant upload is still a
 *   real receipt; saving it whole is what keeps "eating out vs cooking at
 *   home" possible later. The warning offers a discard, it does not require
 *   one.
 * - **The user has the last word.** Pass 2 judges from a store name and a list
 *   of products, which is genuinely ambiguous for a bakery, a pharmacy or a
 *   corner shop. The checkbox is the override, and it is present whether or
 *   not the model raised a warning.
 * - **It says what the consequence is.** "Excluded from grocery insights" is
 *   the whole meaning of the flag, so it is written where the choice is made
 *   rather than discovered later as a total that does not add up.
 */
export function ReceiptRelevanceBanner({
	receiptKind,
	pantryRelevant,
	flaggedItemCount,
	itemCount,
	onPantryRelevantChange,
	onDiscard,
	disabled,
}: ReceiptRelevanceBannerProps) {
	// The model's own verdict, which the user may already have overridden — so
	// the warning is keyed on the flag as it stands, not on the kind alone.
	const warn = !pantryRelevant;

	return (
		<section
			className={`card shadow ${warn ? "bg-warning/10" : "bg-base-200"}`}
			aria-labelledby="relevance-heading"
		>
			<div className="card-body">
				<h2 id="relevance-heading" className="card-title text-lg">
					Grocery insights
				</h2>

				{warn && (
					<p className="text-sm">
						{describeNonPantryReceipt(receiptKind)} It will be saved in full and
						counted in your total spend, but left out of the grocery insights.
					</p>
				)}

				<label className="label cursor-pointer justify-start gap-3">
					<input
						id="receipt-pantry-relevant"
						type="checkbox"
						className="checkbox checkbox-sm"
						checked={pantryRelevant}
						onChange={(e) => onPantryRelevantChange(e.target.checked)}
					/>
					<span className="label-text">
						Count this receipt in the grocery insights
					</span>
				</label>

				<p className="text-sm text-base-content/70">
					Detected as: <strong>{RECEIPT_KIND_LABELS[receiptKind]}</strong>
					{flaggedItemCount > 0 && (
						<>
							{" · "}
							{flaggedItemCount} of {itemCount}{" "}
							{itemCount === 1 ? "item is" : "items are"} marked as not
							groceries
						</>
					)}
				</p>

				{warn && (
					<div className="card-actions">
						<button
							type="button"
							id="discard-receipt"
							className="btn btn-sm btn-outline btn-error"
							onClick={onDiscard}
							disabled={disabled}
						>
							Discard this receipt
						</button>
					</div>
				)}
			</div>
		</section>
	);
}
