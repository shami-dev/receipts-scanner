import { useEffect, useId, useRef } from "react";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";

interface ReplaceAddressDialogProps {
	open: boolean;
	email: string;
	onCancel: () => void;
	/**
	 * The `id` of the caller's `<Form>` / `<fetcher.Form>` that does the work —
	 * the confirm button submits it, so the dialog knows nothing about routes.
	 */
	formId: string;
	/** A replace is in flight; freeze the controls. */
	isReplacing: boolean;
	/**
	 * Why the last attempt failed. Shown inside the dialog, which stays open so
	 * the user can retry — a page toast would sit behind its backdrop.
	 */
	error?: string | null;
}

/**
 * Guards "Replace address" on the To review list address card. Nothing here is
 * unrecoverable the way a discard or a delete is — the pending receipts stay
 * untouched — but the old address stops accepting mail the moment this
 * confirms, so anything still set up to forward to it (a mail client rule, a
 * scanner app) silently starts bouncing.
 */
export function ReplaceAddressDialog({
	open,
	email,
	onCancel,
	formId,
	isReplacing,
	error,
}: ReplaceAddressDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	function dismiss() {
		if (isReplacing) return;
		onCancel();
	}

	useEffect(() => {
		if (!open) return;
		const dialog = ref.current;
		if (!dialog) return;
		dialog.showModal();
		cancelButtonRef.current?.focus();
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
				dismiss();
			}}
		>
			<div className="modal-box max-w-md p-0">
				<div className="flex flex-col gap-4 px-6 pt-6 pb-5">
					<h2 id={headingId} className="text-lg font-semibold tracking-tight">
						Replace your receipts address?
					</h2>
					<p id={descriptionId} className="text-sm text-base-content/80">
						<span className="font-mono text-xs">{email}</span> will stop
						accepting mail right away. Anything still set up to forward there —
						a mail rule, a scanner app — will need the new address instead.
					</p>
					{error && (
						<Banner
							tone="danger"
							icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
							title={error}
						/>
					)}
				</div>

				<div className="flex items-center justify-end gap-2 border-t border-hairline bg-base-200/60 px-6 py-4">
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={dismiss}
						disabled={isReplacing}
					>
						Cancel
					</button>
					<button
						type="submit"
						form={formId}
						className="btn btn-error btn-sm"
						disabled={isReplacing}
					>
						{isReplacing && (
							<span className="loading loading-spinner loading-xs" />
						)}
						Replace address
					</button>
				</div>
			</div>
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
