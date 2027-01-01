import { type ReactNode, type RefObject, useEffect, useRef } from "react";

const DIALOG_BUTTON = "btn h-12 rounded-key px-4 text-base";

/** The buttons under a question. */
export const DIALOG_PRIMARY = `${DIALOG_BUTTON} btn-primary font-semibold`;
export const DIALOG_DANGER = `${DIALOG_BUTTON} border-danger bg-danger font-semibold text-white`;
export const DIALOG_QUIET = `${DIALOG_BUTTON} btn-ghost text-ink`;
export const DIALOG_QUIET_DANGER = `${DIALOG_BUTTON} btn-ghost text-danger-ink`;

interface ModalDialogProps {
	open: boolean;
	headingId: string;
	descriptionId: string;
	/**
	 * Escape or the backdrop — a no-op while `busy`. The caller's own
	 * dismiss button (in `footer`) should call this too, typically guarded
	 * by its own `disabled={busy}` rather than this hook's freeze.
	 */
	onCancel: () => void;
	/** Freezes Escape/backdrop dismissal while a submission is in flight. */
	busy: boolean;
	/** Focused once the dialog opens — normally the safe (Cancel/Stay) button. */
	initialFocusRef: RefObject<HTMLButtonElement | null>;
	/** Wrapper classes around `children`. Default matches every dialog but `UnsavedChangesDialog`'s tighter heading/body gap. */
	bodyClassName?: string;
	/** The dialog's body — heading, description, and any list, preview or error banner. */
	children: ReactNode;
	/** The footer's button row. */
	footer: ReactNode;
}

/**
 * The native-`<dialog>` shell every confirm dialog in the app shares
 * (discard, delete receipt, replace address, bulk discard, unsaved changes):
 * the `showModal()`/`close()` lifecycle keyed off `open`, `aria-labelledby` /
 * `aria-describedby` wiring, Escape/backdrop dismissal that freezes while
 * `busy`, and the `modal-box` + footer + backdrop-button markup. Callers keep
 * their own heading/body content (`children`, inside the shared padded
 * wrapper) and footer buttons (`footer`, inside the shared bordered row) —
 * this owns only what every one of them repeated.
 */
export function ModalDialog({
	open,
	headingId,
	descriptionId,
	onCancel,
	busy,
	initialFocusRef,
	bodyClassName = "flex flex-col gap-4 px-6 pt-6 pb-5",
	children,
	footer,
}: ModalDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);

	function dismiss() {
		if (busy) return;
		onCancel();
	}

	// Sync the native `<dialog>` to `open` — the pattern the React docs give
	// for this exact case (`showModal()` throws if called twice, so the
	// cleanup must `close()`). No React Router idiom applies: a confirm dialog
	// is ephemeral client UI, not a URL-addressable location.
	useEffect(() => {
		if (!open) return;
		const dialog = ref.current;
		if (!dialog) return;
		dialog.showModal();
		initialFocusRef.current?.focus();
		return () => dialog.close();
	}, [open, initialFocusRef]);

	return (
		<dialog
			ref={ref}
			className="modal"
			aria-labelledby={headingId}
			aria-describedby={descriptionId}
			onCancel={(e) => {
				e.preventDefault();
				dismiss();
			}}
		>
			<div className="modal-box max-w-md rounded-2xl bg-card p-0">
				<div className={bodyClassName}>{children}</div>
				<div className="flex items-center justify-end gap-2 px-6 pb-6">
					{footer}
				</div>
			</div>
			{/* Click-outside dismissal — a plain button so the parent's `open`
			    stays the single source of truth, not the dialog's own close. */}
			<button
				type="button"
				className="modal-backdrop cursor-pointer"
				aria-label="Close"
				tabIndex={-1}
				onClick={dismiss}
			/>
		</dialog>
	);
}
