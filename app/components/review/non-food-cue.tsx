import { WarningIcon } from "~/components/icons";

/**
 * The review screen's food-only nudge.
 *
 * This app tracks food and drink only. Pass 2 marks a line
 * `pantryRelevant: false` when it reads as non-food (cleaning products,
 * toiletries, homeware, clothing…), and this cue then appears under that row —
 * advice, never a save gate. A line the user keeps anyway stays in the
 * receipt's total but is left out of every food insight
 * (`pantryOnlyConditions` in `receipts.server.ts`).
 *
 * Two shapes, one file: {@link NonFoodLineCue} sits in the item grid as a
 * `col-span-full` block following the `isProposed` pattern in
 * `review-item-row.tsx`; {@link NonFoodReceiptRollup} is the once-per-receipt
 * summary shown above the items when some lines are flagged, and
 * {@link NonFoodReceiptCue} the discard warning when every line is.
 */

export function NonFoodLineCue() {
	return (
		<div className="col-span-full flex items-start gap-2 rounded-box border border-warning/40 bg-warning/10 px-4 py-3">
			<WarningIcon
				aria-hidden
				className="mt-0.5 h-4 w-4 shrink-0 text-warning"
			/>
			<p className="max-w-prose text-xs text-base-content/85">
				This looks like it isn't food or drink. It's excluded from your food
				insights — it still counts toward the receipt total unless you remove it
				with this row's ✕.
			</p>
		</div>
	);
}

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
		<section
			className="flex items-start gap-3 rounded-box border border-warning/45 bg-warning/10 px-5 py-4"
			aria-label="Non-food lines"
		>
			<WarningIcon
				aria-hidden
				className="mt-0.5 h-5 w-5 shrink-0 text-warning"
			/>
			<div>
				<p className="font-medium text-sm">
					{flaggedCount} of {itemCount}{" "}
					{itemCount === 1 ? "line looks" : "lines look"} non-food
				</p>
				<p className="mt-1 max-w-prose text-xs text-base-content/70">
					Remove them, or keep them in the total but out of your food insights.
				</p>
			</div>
		</section>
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
		<section
			className="rounded-box border border-error bg-error/10 px-5 py-4"
			aria-label="No food on this receipt"
		>
			<p className="text-sm font-medium">No food or drink on this receipt</p>
			<p className="mt-1 max-w-prose text-xs text-base-content/70">
				This app tracks food and drink only.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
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
			</div>
		</section>
	);
}
