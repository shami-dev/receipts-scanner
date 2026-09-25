import { useId, useRef } from "react";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { ModalDialog } from "~/components/ui/modal-dialog";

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
 * scanner app) silently starts bouncing. Built on the shared `ModalDialog`
 * shell.
 */
export function ReplaceAddressDialog({
	open,
	email,
	onCancel,
	formId,
	isReplacing,
	error,
}: ReplaceAddressDialogProps) {
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	return (
		<ModalDialog
			open={open}
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onCancel}
			busy={isReplacing}
			initialFocusRef={cancelButtonRef}
			footer={
				<>
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onCancel}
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
				</>
			}
		>
			<h2 id={headingId} className="text-lg font-semibold tracking-tight">
				Replace your receipts address?
			</h2>
			<p id={descriptionId} className="text-sm text-base-content/80">
				<span className="font-mono text-xs">{email}</span> will stop accepting
				mail right away. Anything still set up to forward there — a mail rule, a
				scanner app — will need the new address instead.
			</p>
			{error && (
				<Banner
					tone="danger"
					icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
					title={error}
				/>
			)}
		</ModalDialog>
	);
}
