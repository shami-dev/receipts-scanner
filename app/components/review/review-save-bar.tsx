import type { ReactNode } from "react";

interface ReviewSaveBarProps {
	/** Optional status line — open checks or "Saving…". Omit when there is nothing to say. */
	headline?: ReactNode;
	detail?: ReactNode;
	/** Button label — "Save · next receipt" in a batch, "Save receipt" alone. */
	saveLabel: string;
	/** Shorter label for a phone-width bar so all three buttons fit on one line. */
	saveLabelShort?: string;
	/** The left button — "Discard" at review, "Cancel" when editing a saved receipt. */
	discardLabel?: string;
	/** Holds Save back without the busy state, e.g. an edit with nothing changed yet. */
	saveDisabled?: boolean;
	isSaving: boolean;
	onDiscard: () => void;
	/** Leave without saving or discarding — the scan stays in To review. Omit for no button. */
	onLater?: () => void;
	laterLabel?: string;
}

/**
 * The action bar, pinned to the bottom of the viewport while the page scrolls:
 * Discard at the left edge, the non-destructive exit and Save at the right, so
 * the destructive action is never next to the primary one. An optional status
 * line sits on the row above. All buttons disable together while saving, so there
 * is never a moment where one looks live and another is busy. Save is a plain
 * `type="submit"` — the enclosing `<form>` owns the submit handler; there is no
 * `onSave` prop.
 */
export function ReviewSaveBar({
	headline,
	detail,
	saveLabel,
	saveLabelShort = saveLabel,
	discardLabel = "Discard",
	saveDisabled = false,
	isSaving,
	onDiscard,
	onLater,
	laterLabel = "Review later",
}: ReviewSaveBarProps) {
	return (
		// Flush to the bottom edge (no gap under it for content to show through),
		// opaque, and as wide as the column it sits in. One row of buttons at
		// every width; the status line, when there is one, takes the row above.
		<div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-t-box border border-hairline border-b-0 bg-base-100 px-3 py-3 sm:gap-x-4 sm:px-4">
			{(headline || detail) && (
				<div className="min-w-0 basis-full text-sm">
					{headline && <p className="font-medium">{headline}</p>}
					{detail && (
						<p className="mt-1 text-xs text-base-content/70">{detail}</p>
					)}
				</div>
			)}
			<button
				type="button"
				className="btn btn-ghost btn-sm mr-auto text-error"
				onClick={onDiscard}
				disabled={isSaving}
			>
				{discardLabel}
			</button>
			{onLater && (
				<button
					type="button"
					className="btn btn-outline btn-sm"
					onClick={onLater}
					disabled={isSaving}
				>
					{laterLabel}
				</button>
			)}
			<button
				id="save-receipt"
				type="submit"
				className="btn btn-primary btn-sm"
				disabled={isSaving || saveDisabled}
			>
				{isSaving && <span className="loading loading-spinner loading-xs" />}
				{isSaving ? (
					"Saving…"
				) : (
					<>
						<span className="sm:hidden">{saveLabelShort}</span>
						<span className="hidden sm:inline">{saveLabel}</span>
					</>
				)}
			</button>
		</div>
	);
}
