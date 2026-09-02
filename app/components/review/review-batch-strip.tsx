interface ReviewBatchStripProps {
	/** 1-based position of this review among the batch's reviews. */
	position: number;
	/** How many reviews the batch produced. */
	total: number;
	/** Preformatted "27. Aug., 20:14" — when the batch was uploaded. */
	uploadedAtLabel: string;
	/**
	 * Jump to the next unfinished review without saving this one. Absent when
	 * this is the last one still open.
	 */
	onSkip?: () => void;
}

/**
 * Progress across a batch of receipts left open by one `/upload`. Batch
 * membership and the "N of M" come from the persisted last-batch tokens
 * cross-referenced against the pending queue, so the count reflects this upload
 * and not a stale review from an earlier sitting. Everything shown is framed off
 * `position` / `total`, so the ordinal, the bar and the counts always agree. No
 * "Previous" — saving advances to the queue head, so backwards navigation would
 * need a rule not worth inventing — and no time estimate, which would be fiction.
 */
export function ReviewBatchStrip({
	position,
	total,
	uploadedAtLabel,
	onSkip,
}: ReviewBatchStripProps) {
	const done = position - 1;
	const toGo = total - position;
	const segments = [
		...Array.from({ length: done }, (_, i) => ({
			key: `done-${i}`,
			tone: "bg-success",
		})),
		{ key: "open", tone: "bg-primary" },
		...Array.from({ length: toGo }, (_, i) => ({
			key: `to-go-${i}`,
			tone: "bg-base-300",
		})),
	];

	return (
		<section className="flex flex-col gap-3.5 rounded-box border border-base-300 bg-base-200/50 px-5 py-4">
			<div className="flex flex-wrap items-center justify-between gap-6">
				<div className="flex flex-wrap items-baseline gap-3">
					<span className="text-sm font-medium">
						Receipt {position} of {total}
					</span>
					<span className="text-xs text-base-content/70">
						from your upload at {uploadedAtLabel}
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
			</div>

			<div className="flex items-center gap-2" aria-hidden="true">
				{segments.map((segment) => (
					<span
						key={segment.key}
						className={`h-1.5 grow rounded-full ${segment.tone}`}
					/>
				))}
			</div>

			<div className="flex flex-wrap items-center gap-x-6 gap-y-2">
				<span className="font-mono text-2xs text-base-content/60">
					{done} done · 1 open · {toGo} to go
				</span>
				<span className="text-2xs text-base-content/70">
					Saving takes you straight to the next one. Stop whenever you like —
					the rest stay in Unfinished reviews for 30 days.
				</span>
			</div>
		</section>
	);
}
