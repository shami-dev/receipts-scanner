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
 * `error` rather than `warning`: this and `ReviewDuplicateNotice` are the two
 * cues where the likely right move is *not* to save. The amber cues
 * (`ReconciliationCue`, and `DatePlausibilityCue` in its dismissible tier) say
 * "check this"; these say "you probably shouldn't keep this", so they get the
 * stronger colour. `DatePlausibilityCue` also turns red for a year the action
 * refuses outright — there the colour means "this cannot be saved as it is",
 * which is the strongest reading of the three.
 */
export function NonPurchaseCue({
	onDiscard,
	onLeaveAsIs,
}: NonPurchaseCueProps) {
	return (
		// Same `<output>` convention as the other review cues — announced when it
		// appears, since it is the result of a check.
		<output
			id="non-purchase-cue"
			tabIndex={-1}
			className="focus-ring block rounded-box border border-error bg-error/10 px-5 py-4"
		>
			<p className="text-sm font-medium">
				This doesn&apos;t look like a purchase receipt
			</p>
			<p className="mt-1 max-w-prose text-xs text-base-content/70">
				We read it as a coupon or information slip rather than a record of
				something bought. If that&apos;s right,{" "}
				<span className="font-medium">Discard</span> it — otherwise check the
				items against the photo and keep going.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<button
					type="button"
					className="btn btn-outline btn-xs"
					onClick={onDiscard}
				>
					Discard this scan
				</button>
				<button
					type="button"
					className="btn btn-ghost btn-xs"
					onClick={onLeaveAsIs}
				>
					Keep it — this is a receipt
				</button>
			</div>
		</output>
	);
}
