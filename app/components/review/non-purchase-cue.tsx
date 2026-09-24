import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";

interface NonPurchaseCueProps {
	/** Throw this scan away — the page's existing discard flow. */
	onDiscard: () => void;
	/** Dismiss the cue for this review — nothing is persisted. */
	onLeaveAsIs: () => void;
}

/**
 * Shown when Pass 2 read the scan as maybe not a purchase receipt at all — a
 * coupon, a discount voucher, a loyalty statement, a marketing insert printed
 * on the same paper. See `isPurchase` in `receipt-purchase-check.ts`.
 *
 * The clear case — Pass 2 says "not a purchase" *and* nothing was paid — is
 * refused at ingest and never reaches this screen. What gets here is Pass 2's
 * unaided suspicion about a receipt that does have a total, where a
 * `gpt-4o-mini` misread would otherwise be an unrecoverable loss. So this
 * offers a way out (Discard) and a way past (Leave it), and never blocks Save
 * — same footing as `ReviewDuplicateNotice` and the relevance panel.
 *
 * `warning`, not `danger`: Save still works here, so it reads as "check this"
 * like the other advisory cues. `danger` is reserved for a banner that means
 * the save can't go through, or already failed — `DatePlausibilityCue`'s
 * hard tier for a year the action refuses outright is the one review cue
 * that still earns it.
 */
export function NonPurchaseCue({
	onDiscard,
	onLeaveAsIs,
}: NonPurchaseCueProps) {
	return (
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="This doesn't look like a purchase receipt"
			detail="It reads as a coupon or information slip, not something bought."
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
						onClick={onLeaveAsIs}
					>
						Keep reviewing
					</button>
				</>
			}
		/>
	);
}
