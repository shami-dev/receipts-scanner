import { useEffect, useId, useRef } from "react";
import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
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
}

/**
 * Replaces the old `window.confirm()` that guarded a discard. Kept deliberately
 * short: a title, one sentence naming what's lost, a compact receipt line so
 * the user can confirm it's the right one, and Cancel + Discard.
 *
 * Built on a native `<dialog>` for the focus trap, Escape handling and inertness
 * of the page behind it. `showModal()` cannot run on the server, so the effect
 * drives it from the `open` prop after mount. Escape and the backdrop route
 * through `dismiss()`, which is a no-op while a discard is in flight; the parent
 * owns `open`, so the effect's own `close()` fires nothing back.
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
}: DiscardDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const cancelButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();

	/** Escape / backdrop / Cancel — ignored while a discard is being submitted. */
	function dismiss() {
		if (isSaving) return;
		onCancel();
	}

	// Sync the native `<dialog>` to the `open` prop — the pattern the React docs
	// give for this exact case (`showModal()` throws if called twice, so the
	// cleanup must `close()`). No React Router idiom applies: a discard
	// confirmation is ephemeral client UI, not a URL-addressable location.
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
							Discard this receipt?
						</h2>
						<p
							id={descriptionId}
							className="mt-2 text-pretty text-sm text-base-content/80"
						>
							This removes the extracted items and the stored photo for good.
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
						Discard
					</button>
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
