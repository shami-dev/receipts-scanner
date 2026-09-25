import { useEffect, useId, useRef } from "react";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { describeCount, formatCurrency, formatReceiptDate } from "~/lib/format";

/** One receipt in the dialog's list — just enough to recognise it by. */
export interface BulkDiscardReceipt {
	token: string;
	store: string;
	/** ISO 8601 transaction date. */
	transactionDate: string;
	totalCents: number;
	currency: string;
}

interface BulkDiscardDialogProps {
	open: boolean;
	receipts: readonly BulkDiscardReceipt[];
	/** Dismiss without discarding (Cancel, Escape, backdrop). */
	onCancel: () => void;
	/**
	 * The `id` of the caller's `<Form>` / `<fetcher.Form>` that does the work —
	 * the confirm button submits it, so the dialog knows nothing about routes.
	 */
	formId: string;
	/** A discard is in flight; freeze the controls. */
	isSaving: boolean;
	/**
	 * Why the last attempt failed. Shown inside the dialog, which stays open so
	 * the user can retry — a page toast would sit behind its backdrop.
	 */
	error?: string | null;
}

/**
 * Guards the To review list's "Discard selected". The single-receipt
 * `DiscardDialog` shows one receipt's photo and item count; with several, a
 * short list of store · date · total is what lets the user check the
 * selection before it goes. Same native-`<dialog>` plumbing as that one.
 */
export function BulkDiscardDialog({
	open,
	receipts,
	onCancel,
	formId,
	isSaving,
	error,
}: BulkDiscardDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();
	const count = describeCount(receipts.length, "receipt");

	function dismiss() {
		if (isSaving) return;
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
					<div>
						<h2 id={headingId} className="text-lg font-semibold tracking-tight">
							Discard {count}?
						</h2>
						<p
							id={descriptionId}
							className="mt-2 text-pretty text-sm text-base-content/80"
						>
							This removes their extracted items and stored photos for good.
						</p>
					</div>

					<ul className="max-h-60 divide-y divide-hairline-soft overflow-y-auto rounded-box border border-base-content/20 bg-wash">
						{receipts.map((receipt) => (
							<li
								key={receipt.token}
								className="flex items-baseline justify-between gap-4 px-4 py-2 text-sm"
							>
								<span className="min-w-0">
									<span className="block truncate font-medium">
										{receipt.store}
									</span>
									<span className="text-base-content/70 text-xs">
										{formatReceiptDate(receipt.transactionDate)}
									</span>
								</span>
								<span className="shrink-0 tabular-nums">
									{formatCurrency(receipt.totalCents, receipt.currency)}
								</span>
							</li>
						))}
					</ul>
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
						disabled={isSaving}
					>
						Cancel
					</button>
					<button
						type="submit"
						form={formId}
						className="btn btn-error btn-sm"
						disabled={isSaving}
					>
						{isSaving && (
							<span className="loading loading-spinner loading-xs" />
						)}
						Discard {count}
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
