import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";

interface NonFoodReceiptRollupProps {
	/** How many lines are flagged as non-food, out of how many. */
	flaggedCount: number;
	itemCount: number;
}

/**
 * Advice in the saved-receipt editor: some lines look non-food, the receipt
 * itself is fine. The app tracks food and drink only, so a line kept anyway
 * stays in the receipt's total but is left out of every food insight
 * (`pantryOnlyConditions` in `receipts.server.ts`).
 */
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
				itemCount === 1 ? "item looks" : "items look"
			} non-food`}
			detail="Remove them, or keep them in the total but out of your food insights."
			ariaLabel="Non-food items"
		/>
	);
}
