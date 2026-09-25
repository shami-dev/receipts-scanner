import { useId, useRef } from "react";
import { ModalDialog } from "~/components/ui/modal-dialog";
import { formatCurrency, formatReceiptDate } from "~/lib/format";

interface DeleteReceiptDialogProps {
	open: boolean;
	storeName: string;
	/** UTC calendar date — read as printed, matching every other receipt date. */
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	onCancel: () => void;
	/**
	 * The `id` of the caller's `<Form>` / `<fetcher.Form>` that does the work —
	 * the confirm button submits it, so the dialog knows nothing about routes.
	 */
	formId: string;
	/** A delete is in flight; freeze the controls. */
	isDeleting: boolean;
}

/**
 * Sketch 2c. Unlike `DiscardDialog` — which guards an unpaid, still-editable
 * draft — this guards a receipt that already counts toward the dashboard, so
 * there's no "keep it for later" option and no acknowledgement checkbox: the
 * one thing worth saying twice is that it's irreversible, which the body text
 * already does. Built on the shared `ModalDialog` shell.
 */
export function DeleteReceiptDialog({
	open,
	storeName,
	transactionDate,
	totalPaidCents,
	currency,
	itemCount,
	onCancel,
	formId,
	isDeleting,
}: DeleteReceiptDialogProps) {
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();
	const summary = `${storeName} · ${formatReceiptDate(transactionDate)}`;

	return (
		<ModalDialog
			open={open}
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onCancel}
			busy={isDeleting}
			initialFocusRef={cancelButtonRef}
			footer={
				<>
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onCancel}
						disabled={isDeleting}
					>
						Cancel
					</button>
					<button
						type="submit"
						form={formId}
						className="btn btn-error btn-sm"
						disabled={isDeleting}
					>
						{isDeleting && (
							<span className="loading loading-spinner loading-xs" />
						)}
						Delete receipt
					</button>
				</>
			}
		>
			<h2 id={headingId} className="text-lg font-semibold tracking-tight">
				Delete this receipt?
			</h2>

			<div className="rounded-box border border-base-content/20 bg-wash px-4 py-3">
				<p className="text-sm font-medium">{summary}</p>
				<p className="mt-1 text-xs text-base-content/70">
					{formatCurrency(totalPaidCents, currency)} · {itemCount}{" "}
					{itemCount === 1 ? "item" : "items"}
				</p>
			</div>

			<p id={descriptionId} className="text-sm text-base-content/80">
				It leaves your dashboard totals, and the photo is deleted too. This
				can't be undone.
			</p>
		</ModalDialog>
	);
}
