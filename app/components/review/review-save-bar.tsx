import type { ReactNode } from "react";

interface ReviewSaveBarProps {
	/** Optional status line — open checks or "Saving…". Omit when there is nothing to say. */
	headline?: ReactNode;
	detail?: ReactNode;
	/** Button label — "Save · next receipt" in a batch, "Save receipt" alone. */
	saveLabel: string;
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
 * line sits between them (above everything on mobile). All buttons disable together while saving, so there
 * is never a moment where one looks live and another is busy. Save is a plain
 * `type="submit"` — the enclosing `<form>` owns the submit handler; there is no
 * `onSave` prop.
 */
export function ReviewSaveBar({
	headline,
	detail,
	saveLabel,
	discardLabel = "Discard",
	saveDisabled = false,
	isSaving,
	onDiscard,
	onLater,
	laterLabel = "Review later",
}: ReviewSaveBarProps) {
	return (
		// Flush to the bottom edge (no gap under it for content to show through),
		// opaque, and as wide as the content column. Mobile stacks Save on top
		// with the two quiet actions under it; from `sm` it is one row.
		<div className="sticky bottom-0 z-20 grid grid-cols-2 items-center gap-x-4 gap-y-2 rounded-t-box border border-hairline border-b-0 bg-base-100 px-4 py-3 sm:flex">
			{(headline || detail) && (
				<div className="order-first col-span-2 min-w-0 text-sm sm:order-2 sm:flex-1">
					{headline && <p className="font-medium">{headline}</p>}
					{detail && (
						<p className="mt-1 text-xs text-base-content/70">{detail}</p>
					)}
				</div>
			)}
			<button
				id="save-receipt"
				type="submit"
				className="btn btn-primary btn-sm order-1 col-span-2 sm:order-4 sm:ml-2"
				disabled={isSaving || saveDisabled}
			>
				{isSaving && <span className="loading loading-spinner loading-xs" />}
				{isSaving ? "Saving…" : saveLabel}
			</button>
			<button
				type="button"
				className="btn btn-ghost btn-sm order-2 justify-self-start sm:order-1 sm:mr-auto"
				onClick={onDiscard}
				disabled={isSaving}
			>
				{discardLabel}
			</button>
			{onLater && (
				<button
					type="button"
					className="btn btn-outline btn-sm order-3 justify-self-end sm:order-3"
					onClick={onLater}
					disabled={isSaving}
				>
					{laterLabel}
				</button>
			)}
		</div>
	);
}
