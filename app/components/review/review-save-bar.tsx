import type { ReactNode } from "react";
import { Link } from "react-router";

interface ReviewSaveBarProps {
	/** Optional status line — "Saving…", or an edit's change count. Omit when there is nothing to say. */
	headline?: ReactNode;
	detail?: ReactNode;
	/** Button label — "Save" at review, "Save changes" when editing a saved receipt. */
	saveLabel: string;
	/** Shorter label for a phone-width bar so all three buttons fit on one line. */
	saveLabelShort?: string;
	/** The left button — "Discard" at review, "Cancel" when editing a saved receipt. */
	discardLabel?: string;
	/** Holds Save back without the busy state, e.g. an edit with nothing changed yet. */
	saveDisabled?: boolean;
	isSaving: boolean;
	/**
	 * The left button opens a confirmation (review's Discard). Give either this
	 * or `discardHref` — a plain navigation (edit's Cancel) — never both.
	 */
	onDiscard?: () => void;
	/** The left button is a plain navigation instead of a confirmation. */
	discardHref?: string;
	/**
	 * Leave without saving or discarding — the scan stays in To review. Give
	 * either this, `laterHref`, or neither (no button).
	 */
	onLater?: () => void;
	/** "Review later" is a plain navigation rather than a callback. */
	laterHref?: string;
	laterLabel?: string;
	/**
	 * Save, then open the next receipt waiting in To review. Omit when none is
	 * waiting — plain Save is then the only way forward.
	 */
	onSaveAndNext?: () => void;
	/** The save in flight is Save and next's, so its button carries the spinner. */
	savingNext?: boolean;
}

/**
 * The action bar, pinned to the bottom of the viewport while the page scrolls:
 * Discard at the left edge, the non-destructive exit and the saves at the
 * right, so the destructive action is never next to the primary one. Save
 * always ends the review; "Save and next", shown only while other receipts are
 * waiting, is the opt-in to keep going — scanning a second receipt is not a
 * decision to review a batch. Weight climbs left to right: the two exits are
 * ghost buttons, Save and next is outlined as Save's sibling, Save is primary. An optional status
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
	discardHref,
	onLater,
	laterHref,
	laterLabel = "Review later",
	onSaveAndNext,
	savingNext = false,
}: ReviewSaveBarProps) {
	// Four buttons don't fit one phone-width row. Under `sm` they become a 2×2
	// grid of equal cells instead of wrapping unevenly: the exits on top, the
	// saves on the bottom row nearest the thumb, Save in the corner.
	const grid = (onLater != null || laterHref != null) && onSaveAndNext != null;
	const cell = grid ? "max-sm:w-full" : "";
	return (
		// Flush to the bottom edge (no gap under it for content to show through),
		// opaque, and as wide as the column it sits in. One row of buttons (the
		// phone grid above aside); the status line, when there is one, takes the
		// row above.
		<div
			className={`sticky bottom-0 z-20 items-center gap-x-2 gap-y-2 rounded-box border border-hairline bg-base-100 px-3 py-3 sm:flex sm:flex-wrap sm:gap-x-4 sm:px-4 ${grid ? "grid grid-cols-2" : "flex flex-wrap"}`}
		>
			{(headline || detail) && (
				<div className="col-span-2 min-w-0 basis-full text-sm">
					{headline && <p className="font-medium">{headline}</p>}
					{detail && (
						<p className="mt-1 text-xs text-base-content/70">{detail}</p>
					)}
				</div>
			)}
			{discardHref ? (
				<Link
					to={discardHref}
					className={`btn btn-ghost btn-sm text-error ${grid ? "max-sm:w-full sm:mr-auto" : "mr-auto"} ${isSaving ? "btn-disabled" : ""}`}
					aria-disabled={isSaving}
					onClick={(e) => {
						if (isSaving) e.preventDefault();
					}}
				>
					{discardLabel}
				</Link>
			) : (
				<button
					type="button"
					className={`btn btn-ghost btn-sm text-error ${grid ? "max-sm:w-full sm:mr-auto" : "mr-auto"}`}
					onClick={onDiscard}
					disabled={isSaving}
				>
					{discardLabel}
				</button>
			)}
			{laterHref ? (
				<Link
					to={laterHref}
					className={`btn btn-ghost btn-sm ${cell} ${isSaving ? "btn-disabled" : ""}`}
					aria-disabled={isSaving}
					onClick={(e) => {
						if (isSaving) e.preventDefault();
					}}
				>
					{laterLabel}
				</Link>
			) : (
				onLater && (
					<button
						type="button"
						className={`btn btn-ghost btn-sm ${cell}`}
						onClick={onLater}
						disabled={isSaving}
					>
						{laterLabel}
					</button>
				)
			)}
			{onSaveAndNext && (
				// A plain button, not a second submit: the form's implicit
				// submission (Enter in a field) takes its first submit button,
				// and that should stay plain Save.
				<button
					type="button"
					className={`btn btn-outline btn-sm ${cell}`}
					onClick={onSaveAndNext}
					disabled={isSaving || saveDisabled}
				>
					{isSaving && savingNext && (
						<span className="loading loading-spinner loading-xs" />
					)}
					{isSaving && savingNext ? "Saving…" : "Save and next"}
				</button>
			)}
			<button
				id="save-receipt"
				type="submit"
				className={`btn btn-primary btn-sm ${cell}`}
				disabled={isSaving || saveDisabled}
			>
				{isSaving && !savingNext && (
					<span className="loading loading-spinner loading-xs" />
				)}
				{isSaving && !savingNext ? (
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
