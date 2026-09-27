import { useId, useRef } from "react";
import { ModalDialog } from "~/components/ui/modal-dialog";

interface UnsavedChangesDialogProps {
	open: boolean;
	/** Stay on the page — Escape, backdrop, or the Keep editing button. */
	onStay: () => void;
	/** Leave anyway, discarding the in-progress edits. */
	onLeave: () => void;
}

/**
 * Guards a `useBlocker`ed navigation away from a dirty draft (a nav `<Link>`,
 * Back/Forward, or a URL typed in) — the same "you'll lose your edits"
 * decision `DiscardDialog` asks before a real discard, but here the leave
 * itself carries no request: `onLeave` just lets the blocked navigation
 * through. The only dialog with no submission in flight to freeze against.
 */
export function UnsavedChangesDialog({
	open,
	onStay,
	onLeave,
}: UnsavedChangesDialogProps) {
	const stayButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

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
						className="btn btn-outline btn-sm"
						onClick={onStay}
					>
						Keep editing
					</button>
					<button
						type="button"
						className="btn btn-error btn-sm"
						onClick={onLeave}
					>
						Leave
					</button>
				</>
			}
		>
			<h2 id={headingId} className="text-lg font-semibold tracking-tight">
				Leave without saving?
			</h2>
			<p
				id={descriptionId}
				className="text-pretty text-sm text-base-content/80"
			>
				Your changes to this receipt haven't been saved. Leaving now will lose
				them.
			</p>
		</ModalDialog>
	);
}
