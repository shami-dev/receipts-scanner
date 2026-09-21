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
 * line sits between them. All buttons disable together while saving, so there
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
		<div className="sticky bottom-4 z-20 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-box border border-hairline bg-base-200 px-5 py-3 shadow-lg">
			<button
				type="button"
				className="btn btn-ghost btn-sm"
				onClick={onDiscard}
				disabled={isSaving}
			>
				{discardLabel}
			</button>
			{(headline || detail) && (
				<div className="min-w-0 flex-1 text-sm">
					{headline && <p className="font-medium">{headline}</p>}
					{detail && (
						<p className="mt-1 text-xs text-base-content/70">{detail}</p>
					)}
				</div>
			)}
			<div className="ml-auto flex items-center gap-2">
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
					{isSaving ? "Saving…" : saveLabel}
				</button>
			</div>
		</div>
	);
}
