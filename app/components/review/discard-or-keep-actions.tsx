interface DiscardOrKeepActionsProps {
	/**
	 * Throw this receipt away — the page's existing discard flow. Omit where
	 * nothing can be discarded (the demo), and only Keep reviewing is offered.
	 */
	onDiscard?: () => void;
	/** The receipt is fine: dismiss the cue and carry on reviewing. */
	onKeepReviewing: () => void;
	/** A save (or a discard) is already in flight; freeze both actions. */
	disabled?: boolean;
}

/**
 * The one answer pair every receipt-level "maybe throw this away" cue offers —
 * `ReviewDuplicateNotice`, `NonPurchaseCue`, `NonFoodReceiptCue`. Discard opens
 * the page's confirmation dialog; Keep reviewing only dismisses the cue. Neither
 * saves: a cue is never a shortcut past the review — Save stays at the foot of
 * the page, after the fields have been looked at.
 */
export function DiscardOrKeepActions({
	onDiscard,
	onKeepReviewing,
	disabled = false,
}: DiscardOrKeepActionsProps) {
	return (
		<>
			{onDiscard && (
				<button
					type="button"
					className="btn btn-error btn-sm"
					onClick={onDiscard}
					disabled={disabled}
				>
					Discard receipt
				</button>
			)}
			<button
				type="button"
				// Alone, an outline: a bare ghost label reads as stray indented text.
				className={`btn btn-sm ${onDiscard ? "btn-ghost" : "btn-outline"}`}
				onClick={onKeepReviewing}
				disabled={disabled}
			>
				Keep reviewing
			</button>
		</>
	);
}
