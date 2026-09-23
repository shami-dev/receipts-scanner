interface ReviewQueueStripProps {
	/** 1-based position of this review in To review order. */
	position: number;
	/** How many reviews are waiting in the To review list, this one included. */
	total: number;
	/**
	 * Jump to the next review in the To review list without saving this one. Absent when
	 * this is the only one waiting.
	 */
	onSkip?: () => void;
}

/**
 * Where this review sits in the To review list, when more than one is waiting.
 *
 * Framed off the live queue rather than the upload that produced it: a review
 * is finished by leaving the queue, so earlier reviews are not "done" ones, just
 * other receipts still waiting — which is why there is no done / to-go split and
 * no progress bar pretending otherwise. No "Previous": saving moves forward in
 * To review order, and backwards navigation would need a rule not worth inventing.
 */
export function ReviewQueueStrip({
	position,
	total,
	onSkip,
}: ReviewQueueStripProps) {
	return (
		<section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-box border border-hairline bg-base-200/50 px-5 py-4">
			<div className="flex flex-col gap-1">
				<span className="text-sm font-medium">
					Receipt <span className="tabular-nums">{position}</span> of{" "}
					<span className="tabular-nums">{total}</span> to review
				</span>
				<span className="text-xs text-base-content/70">
					Saving takes you straight to the next one. Stop whenever you like —
					the rest wait in To review for 30 days.
				</span>
			</div>
			{onSkip && (
				<button
					type="button"
					className="btn btn-outline btn-xs"
					onClick={onSkip}
				>
					Skip for now
				</button>
			)}
		</section>
	);
}
