import { useId, useRef } from "react";
import { WarningIcon, XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { ModalDialog } from "~/components/ui/modal-dialog";
import { formatCurrency, formatReceiptDate } from "~/lib/format";

interface DiscardDialogProps {
	open: boolean;
	/** Store name, for the summary line. */
	storeName: string;
	/** ISO 8601 transaction date; only its `YYYY-MM-DD` prefix is shown. */
	transactionDate: string;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	previewUrl: string | null;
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
	/**
	 * `warning` when the last attempt's outcome is unknown rather than failed —
	 * the answer never arrived, and the receipt may already be gone.
	 */
	errorTone?: "danger" | "warning";
}

/**
 * Replaces the old `window.confirm()` that guarded a discard. Kept deliberately
 * short: a title, one sentence naming what's lost, a compact receipt line so
 * the user can confirm it's the right one, and Cancel + Discard.
 *
 * Built on the shared `ModalDialog` shell for the focus trap, Escape handling
 * and inertness of the page behind it.
 */
export function DiscardDialog({
	open,
	storeName,
	transactionDate,
	totalPaidCents,
	currency,
	itemCount,
	previewUrl,
	onCancel,
	formId,
	isSaving,
	error,
	errorTone = "danger",
}: DiscardDialogProps) {
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	return (
		<ModalDialog
			open={open}
			headingId={headingId}
			descriptionId={descriptionId}
			onCancel={onCancel}
			busy={isSaving}
			initialFocusRef={cancelButtonRef}
			footer={
				<>
					<button
						ref={cancelButtonRef}
						type="button"
						className="btn btn-outline btn-sm"
						onClick={onCancel}
						disabled={isSaving}
					>
						Keep reviewing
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
						Discard receipt
					</button>
				</>
			}
		>
			<div>
				<h2 id={headingId} className="text-lg font-semibold tracking-tight">
					Discard this receipt?
				</h2>
				<p
					id={descriptionId}
					className="mt-2 text-pretty text-sm text-base-content/80"
				>
					Its items and photo are removed for good.
				</p>
			</div>

			<div className="flex items-center gap-4 rounded-box border border-base-content/20 bg-wash px-4 py-4">
				{previewUrl ? (
					<img
						src={previewUrl}
						alt=""
						className="h-12 w-10 shrink-0 rounded-field border border-hairline object-cover"
					/>
				) : (
					<div className="h-12 w-10 shrink-0 rounded-field border border-hairline bg-track" />
				)}
				<div className="flex min-w-0 flex-col gap-1">
					<span className="text-pretty break-words font-medium text-base">
						{storeName}
					</span>
					<span className="text-sm text-base-content/70">
						{formatReceiptDate(transactionDate)}
					</span>
					<span className="text-pretty text-sm">
						{`${itemCount} ${itemCount === 1 ? "item" : "items"} · ${formatCurrency(totalPaidCents, currency)}`}
					</span>
				</div>
			</div>
			{error && (
				<Banner
					tone={errorTone}
					icon={
						errorTone === "warning" ? (
							<WarningIcon aria-hidden className="h-5 w-5" />
						) : (
							<XCircleIcon aria-hidden className="h-5 w-5" />
						)
					}
					title={error}
				/>
			)}
		</ModalDialog>
	);
}
