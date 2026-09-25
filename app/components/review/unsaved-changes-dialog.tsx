import { useEffect, useId, useRef } from "react";

interface UnsavedChangesDialogProps {
	open: boolean;
	/** Stay on the page — Escape, backdrop, or the Stay button. */
	onStay: () => void;
	/** Leave anyway, discarding the in-progress edits. */
	onLeave: () => void;
}

/**
 * Guards a `useBlocker`ed navigation away from a dirty draft (a nav `<Link>`,
 * Back/Forward, or a URL typed in) — the same "you'll lose your edits"
 * decision `DiscardDialog` asks before a real discard, but here the leave
 * itself carries no request: `onLeave` just lets the blocked navigation
 * through.
 */
export function UnsavedChangesDialog({
	open,
	onStay,
	onLeave,
}: UnsavedChangesDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const stayButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	useEffect(() => {
		if (!open) return;
		const dialog = ref.current;
		if (!dialog) return;
		dialog.showModal();
		stayButtonRef.current?.focus();
		return () => dialog.close();
	}, [open]);

	return (
		<dialog
			ref={ref}
			className="modal"
			aria-labelledby={headingId}
			aria-describedby={descriptionId}
			onCancel={(e) => {
				e.preventDefault();
				onStay();
			}}
		>
			<div className="modal-box max-w-md p-0">
				<div className="flex flex-col gap-2 px-6 pt-6 pb-5">
					<h2 id={headingId} className="text-lg font-semibold tracking-tight">
						Leave without saving?
					</h2>
					<p
						id={descriptionId}
						className="text-pretty text-sm text-base-content/80"
					>
						Your changes to this receipt haven't been saved. Leaving now will
						lose them.
					</p>
				</div>
				<div className="flex items-center justify-end gap-2 border-t border-hairline bg-base-200/60 px-6 py-4">
					<button
						ref={stayButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onStay}
					>
						Stay
					</button>
					<button
						type="button"
						className="btn btn-error btn-sm"
						onClick={onLeave}
					>
						Leave
					</button>
				</div>
			</div>
			<button
				type="button"
				className="modal-backdrop cursor-pointer"
				aria-label="Close"
				tabIndex={-1}
				onClick={onStay}
			/>
		</dialog>
	);
}
