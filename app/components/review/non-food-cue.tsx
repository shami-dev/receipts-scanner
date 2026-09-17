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
 * summary shown above the items when any line is flagged.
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

export function NonFoodReceiptRollup({
	flaggedCount,
	itemCount,
}: NonFoodReceiptRollupProps) {
	if (flaggedCount === 0) return null;

	return (
		<section
			className="flex items-start gap-4 rounded-box border border-warning/45 bg-warning/10 px-5 py-4"
			aria-label="Non-food lines"
		>
			<WarningIcon
				aria-hidden
				className="mt-0.5 h-6 w-6 shrink-0 text-warning"
			/>
			<div>
				<p className="font-medium text-base">
					{flaggedCount} of {itemCount}{" "}
					{itemCount === 1 ? "line looks" : "lines look"} non-food
				</p>
				<p className="mt-1 max-w-3xl text-sm text-base-content/80">
					This app tracks food and drink only. Each flagged line is marked below
					— remove the ones that don't belong, or keep them and they'll stay in
					the receipt total but out of your food insights.
				</p>
			</div>
		</section>
	);
}
