import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";

/**
 * The review screen's food-only nudges, at receipt level.
 *
 * This app tracks food and drink only. Pass 2 marks a line
 * `pantryRelevant: false` when it reads as non-food (cleaning products,
 * toiletries, homeware, clothing…) — advice, never a save gate. A line the user
 * keeps anyway stays in the receipt's total but is left out of every food
 * insight (`pantryOnlyConditions` in `receipts.server.ts`). The model's call
 * stands: the per-line UI (`ReviewItemRow`) is a "Not food" badge beside the
 * item name, an "I reviewed" checkbox that acknowledges it, and a separate,
 * always-available "Remove item" link (with its own yes/no) — never an
 * editable Food/Non-food choice; nothing repeats that here.
 *
 * {@link NonFoodReceiptRollup} is the once-per-receipt summary — reused by the
 * saved-receipt editor (`receipt-edit-form.tsx`), where it states a fact about
 * what was saved rather than something to act on, which is why the live
 * review screen (`to-review.receipt.tsx`) dropped it: a per-line badge the
 * user can clear is a better fit there than a receipt-level count that can't
 * reflect those acknowledgements. {@link NonFoodReceiptCue} is the discard
 * warning when every line is non-food, unchanged on both screens — `warning`
 * tone, since Save still works.
 */

interface NonFoodReceiptRollupProps {
	/** How many lines are flagged as non-food, out of how many. */
	flaggedCount: number;
	itemCount: number;
}

/** Line-level advice: some lines look non-food, the receipt itself is fine. */
export function NonFoodReceiptRollup({
	flaggedCount,
	itemCount,
}: NonFoodReceiptRollupProps) {
	if (flaggedCount === 0) return null;

	return (
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title={`${flaggedCount} of ${itemCount} ${
				itemCount === 1 ? "line looks" : "lines look"
			} non-food`}
			detail="Remove them, or keep them in the total but out of your food insights."
			ariaLabel="Non-food lines"
		/>
	);
}

interface NonFoodReceiptCueProps {
	/** Throw this scan away — the page's existing discard flow. */
	onDiscard: () => void;
	/** The scan is fine: dismiss the cue and carry on reviewing. */
	onKeepReviewing: () => void;
}

/**
 * Receipt-level warning: every line is non-food, so the likely right move is to
 * discard the scan. Same footing as `NonPurchaseCue` and
 * `ReviewDuplicateNotice` — never blocks Save.
 */
export function NonFoodReceiptCue({
	onDiscard,
	onKeepReviewing,
}: NonFoodReceiptCueProps) {
	return (
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="No food or drink on this receipt"
			detail="This app tracks food and drink only."
			ariaLabel="No food on this receipt"
			actions={
				<>
					<button
						type="button"
						className="btn btn-error btn-sm"
						onClick={onDiscard}
					>
						Discard this scan
					</button>
					<button
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={onKeepReviewing}
					>
						Keep reviewing
					</button>
				</>
			}
		/>
	);
}
