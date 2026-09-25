import { useEffect, useId, useRef } from "react";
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
 * already does.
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
	const ref = useRef<HTMLDialogElement>(null);
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	function dismiss() {
		if (isDeleting) return;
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

	const summary = `${storeName} · ${formatReceiptDate(transactionDate)}`;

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
				</div>

				<div className="flex items-center justify-end gap-2 border-t border-hairline bg-base-200/60 px-6 py-4">
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={dismiss}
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
