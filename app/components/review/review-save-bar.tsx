import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { Link } from "react-router";

/** The left button — either a confirmation (review's Discard) or a plain navigation (edit's Cancel), never both. */
type DiscardSlot =
	| { onDiscard: () => void; discardHref?: never }
	| { onDiscard?: never; discardHref: string };

/** "Review later" — a callback, a plain navigation, or omitted (no button). */
type LaterSlot =
	| { onLater: () => void; laterHref?: never }
	| { onLater?: never; laterHref: string }
	| { onLater?: never; laterHref?: never };

interface ReviewSaveBarBaseProps {
	/** Optional status line — "Saving…", or an edit's change count. Omit when there is nothing to say. */
	headline?: ReactNode;
	detail?: ReactNode;
	/** Button label — "Save" at review, "Save changes" when editing a saved receipt. */
	saveLabel: string;
	/** The left button's label — "Discard" at review, "Cancel" when editing a saved receipt. */
	discardLabel?: string;
	/** Holds Save back without the busy state, e.g. an edit with nothing changed yet. */
	saveDisabled?: boolean;
	isSaving: boolean;
	/**
	 * Save, then open the next receipt waiting in To review. Omit when none is
	 * waiting — plain Save is then the only way forward.
	 */
	onSaveAndNext?: () => void;
	/** The save in flight is Save and next's, so its button carries the spinner. */
	savingNext?: boolean;
}

type ReviewSaveBarProps = ReviewSaveBarBaseProps & DiscardSlot & LaterSlot;

/**
 * Flush to the bottom edge (no gap under it for content to show through),
 * opaque, and as wide as the column it sits in.
 */
const BAR =
	"sticky bottom-0 z-20 items-center gap-x-2 gap-y-2 rounded-box border border-hairline bg-base-100 px-3 pt-3 pb-[max(0.75rem,var(--safe-bottom))] sm:flex sm:flex-wrap sm:gap-x-4 sm:px-4";

/**
 * Says how tall the bar is, for a toast on a phone to come out above it
 * (`--save-bar`, read by `toast-tray` in `styles/shell.css`).
 */
function useBarHeight() {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const bar = ref.current;
		if (!bar) return;
		const root = document.documentElement;
		const observer = new ResizeObserver(() =>
			root.style.setProperty("--save-bar", `${bar.offsetHeight}px`),
		);
		observer.observe(bar);
		return () => {
			observer.disconnect();
			root.style.removeProperty("--save-bar");
		};
	}, []);
	return ref;
}

/**
 * Stands where the save bar does while reviewing in the demo: the fields can
 * be tried, but there is no account to save the receipt to.
 */
export function DemoSaveBar() {
	const ref = useBarHeight();
	return (
		<div ref={ref} data-save-bar className={`flex justify-between ${BAR}`}>
			<p className="min-w-0 flex-1 text-pretty text-sm">
				Try out any field. Saving a receipt needs an account.
			</p>
			<Link to="/register" className="btn btn-primary btn-sm">
				Create account
			</Link>
		</div>
	);
}

interface ExitActionProps {
	label: string;
	isSaving: boolean;
	className: string;
	onClick?: () => void;
	/** A plain navigation instead of a callback — renders a `<Link>`, disabled via `aria-disabled` and a `preventDefault` guard rather than the `disabled` attribute anchors don't support. */
	href?: string;
}

function ExitAction({
	label,
	isSaving,
	className,
	onClick,
	href,
}: ExitActionProps) {
	if (href) {
		return (
			<Link
				to={href}
				className={`${className} ${isSaving ? "btn-disabled" : ""}`}
				aria-disabled={isSaving}
				onClick={(e) => {
					if (isSaving) e.preventDefault();
				}}
			>
				{label}
			</Link>
		);
	}
	return (
		// `cursor-pointer` is redundant with the `btn` class every caller passes
		// today, but explicit here since `className` is a caller-supplied prop
		// the cursor-pointer-clickables guard can't read the text of.
		<button
			type="button"
			className={`cursor-pointer ${className}`}
			onClick={onClick}
			disabled={isSaving}
		>
			{label}
		</button>
	);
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
	discardLabel = "Discard",
	saveDisabled = false,
	isSaving,
	onDiscard,
	discardHref,
	onLater,
	laterHref,
	onSaveAndNext,
	savingNext = false,
}: ReviewSaveBarProps) {
	// Four buttons don't fit one phone-width row. Under `sm` they become a 2×2
	// grid of equal cells instead of wrapping unevenly: the exits on top, the
	// saves on the bottom row nearest the thumb, Save in the corner.
	const grid = (onLater != null || laterHref != null) && onSaveAndNext != null;
	const cell = grid ? "max-sm:w-full" : "";
	const ref = useBarHeight();
	return (
		// One row of buttons (the phone grid above aside); the status line, when
		// there is one, takes the row above.
		<div
			ref={ref}
			// Read by `belowPinnedPhoto`, which leaves these buttons out.
			data-save-bar
			className={`${BAR} ${grid ? "grid grid-cols-2" : "flex flex-wrap"}`}
		>
			{(headline || detail) && (
				<div className="col-span-2 min-w-0 basis-full text-sm">
					{headline && <p className="font-medium">{headline}</p>}
					{detail && (
						<p className="mt-1 text-xs text-base-content/70">{detail}</p>
					)}
				</div>
			)}
			<ExitAction
				label={discardLabel}
				isSaving={isSaving}
				className={`btn btn-ghost btn-sm text-error ${grid ? "max-sm:w-full sm:mr-auto" : "mr-auto"}`}
				onClick={onDiscard}
				href={discardHref}
			/>
			{(onLater || laterHref) && (
				<ExitAction
					label="Review later"
					isSaving={isSaving}
					className={`btn btn-ghost btn-sm ${cell}`}
					onClick={onLater}
					href={laterHref}
				/>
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
				{isSaving && !savingNext ? "Saving…" : saveLabel}
			</button>
		</div>
	);
}
