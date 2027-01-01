import { useId, useRef } from "react";
import { CrossLine } from "~/components/line-icons";
import {
	DIALOG_DANGER,
	DIALOG_PRIMARY,
	DIALOG_QUIET,
	DIALOG_QUIET_DANGER,
	ModalDialog,
} from "~/components/ui/modal-dialog";

interface UnsavedChangesDialogProps {
	open: boolean;
	/** Stay on the page — Escape, backdrop, or the Keep editing / close button. */
	onStay: () => void;
	/** Leave anyway, discarding the in-progress edits. */
	onLeave: () => void;
	/**
	 * Keep the edits and then leave — the review page parks the receipt in To
	 * review. Omit where there is nowhere to keep them (a saved receipt's
	 * edit), and the dialog asks only Leave or Keep editing.
	 */
	onKeep?: () => void;
}

/**
 * Guards a `useBlocker`ed navigation away from a dirty draft (a nav `<Link>`,
 * Back/Forward, or a URL typed in) — the same "you'll lose your edits"
 * decision `DiscardDialog` asks before a real discard, but here the leave
 * itself carries no request: `onLeave` just lets the blocked navigation
 * through. The only dialog with no submission in flight to freeze against.
 *
 * With `onKeep` the question becomes keep-or-not, and staying moves to a
 * close button in the corner: a review left part-way is far more often one to
 * finish later than one to throw away, so those are the two answers on offer.
 * "Don't keep", not "Discard": Discard throws away the whole receipt, and here
 * the receipt stays in To review — only the edits go.
 */
export function UnsavedChangesDialog({
	open,
	onStay,
	onLeave,
	onKeep,
}: UnsavedChangesDialogProps) {
	const stayButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	if (onKeep) {
		return (
			<ModalDialog
				open={open}
				headingId={headingId}
				descriptionId={descriptionId}
				onCancel={onStay}
				busy={false}
				initialFocusRef={stayButtonRef}
				bodyClassName="relative flex flex-col gap-2 px-6 pt-6 pb-5"
				footer={
					<>
						<button
							type="button"
							className={`${DIALOG_QUIET_DANGER} mr-auto cursor-pointer`}
							onClick={onLeave}
						>
							Don&apos;t keep
						</button>
						<button
							type="button"
							className={`${DIALOG_PRIMARY} cursor-pointer`}
							onClick={onKeep}
						>
							Keep changes
						</button>
					</>
				}
			>
				{/* Focused first, so a stray Enter stays on the page. */}
				<button
					ref={stayButtonRef}
					type="button"
					className="press-ink absolute top-3 right-3 grid size-11 cursor-pointer place-items-center rounded-key text-ink"
					onClick={onStay}
					aria-label="Close"
				>
					<CrossLine className="size-5" />
				</button>
				<h2 id={headingId} className="pr-10 font-semibold text-ink text-xl">
					Keep your changes?
				</h2>
				<p id={descriptionId} className="text-pretty">
					This receipt isn&apos;t saved yet. Keep your changes to finish it
					later from To review.
				</p>
			</ModalDialog>
		);
	}

	return (
		<ModalDialog
			open={open}
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onStay}
			busy={false}
			initialFocusRef={stayButtonRef}
			bodyClassName="flex flex-col gap-2 px-6 pt-6 pb-5"
			footer={
				<>
					<button
						ref={stayButtonRef}
						type="button"
						className={`${DIALOG_QUIET} cursor-pointer`}
						onClick={onStay}
					>
						Keep editing
					</button>
					<button
						type="button"
						className={`${DIALOG_DANGER} cursor-pointer`}
						onClick={onLeave}
					>
						Leave
					</button>
				</>
			}
		>
			<h2 id={headingId} className="font-semibold text-ink text-xl">
				Leave without saving?
			</h2>
			<p id={descriptionId} className="text-pretty">
				Your changes to this receipt haven't been saved. Leaving now will lose
				them.
			</p>
		</ModalDialog>
	);
}
