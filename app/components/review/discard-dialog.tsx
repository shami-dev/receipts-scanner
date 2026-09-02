import { useEffect, useId, useRef, useState } from "react";
import { formatCurrency, formatDate } from "~/lib/format";
import { toDateInputValue } from "~/lib/receipt-draft";

interface DiscardDialogProps {
	open: boolean;
	/** Store name, for the summary line. */
	storeName: string;
	/** ISO 8601 transaction date; only its `YYYY-MM-DD` prefix is shown. */
	transactionDate: string;
	totalPaidCents: number;
	currency: string;
	itemCount: number;
	/** When the pending row was created — i.e. when the scan happened. */
	createdAt: Date;
	previewUrl: string | null;
	/** Dismiss without discarding (Cancel, Escape, backdrop). */
	onCancel: () => void;
	/** "Keep it for later" — leave the review in place and go back to /upload. */
	onKeepForLater: () => void;
	/** Discard permanently — only reachable once the checkbox is ticked. */
	onConfirm: () => void;
	/** A discard (or a save) is in flight; freeze the controls. */
	isSaving: boolean;
}

/** "27. Aug. 2026" from an ISO string, parsed as a plain calendar date. */
function formatReceiptDate(iso: string): string {
	const [y, m, d] = toDateInputValue(iso).split("-").map(Number);
	if (!y || !m || !d) return toDateInputValue(iso);
	return formatDate(new Date(y, m - 1, d), "de-DE", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}

/** "27. Aug., 20:14" — the day and time the scan was taken. */
function formatScannedAt(date: Date): string {
	const day = formatDate(date, "de-DE", { day: "numeric", month: "short" });
	const time = formatDate(date, "de-DE", {
		hour: "2-digit",
		minute: "2-digit",
	});
	return `${day}, ${time}`;
}

/**
 * Replaces the old `window.confirm()` that guarded a discard. Discarding is the
 * one destructive action in the flow — it deletes a paid extraction and an
 * unrecoverable file — so this dialog is deliberately slower than the rest of
 * the product: it names what disappears, shows the receipt so the user can be
 * sure it is the right one, and is honest that the scan is not refunded (which
 * matches the standing no-refunds decision — a refund is the way around a cap).
 *
 * The acknowledgement checkbox keeps "Discard permanently" disabled until it is
 * ticked. "Keep it for later" is a full third option, because the most common
 * intent behind a Discard click is uncertainty, not deletion.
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
	createdAt,
	previewUrl,
	onCancel,
	onKeepForLater,
	onConfirm,
	isSaving,
}: DiscardDialogProps) {
	const ref = useRef<HTMLDialogElement>(null);
	const keepButtonRef = useRef<HTMLButtonElement>(null);
	const headingId = useId();
	const descriptionId = useId();
	const [ack, setAck] = useState(false);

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
		setAck(false);
		dialog.showModal();
		// Land focus on the safe default rather than the ack checkbox that
		// `showModal()` would otherwise pick as the first focusable child.
		keepButtonRef.current?.focus();
		return () => dialog.close();
	}, [open]);

	const summary = `${storeName} · ${formatReceiptDate(transactionDate)} · ${formatCurrency(
		totalPaidCents,
		currency,
	)}`;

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
			<div className="modal-box max-w-lg p-0">
				<div className="flex flex-col gap-4 px-6 pt-6 pb-5">
					<div>
						<h2 id={headingId} className="text-lg font-semibold tracking-tight">
							Discard this receipt?
						</h2>
						<p id={descriptionId} className="mt-2 text-sm text-base-content/80">
							This removes the extracted items and the stored photo. Neither can
							be brought back, and the scan it used isn't refunded.
						</p>
					</div>

					<div className="flex items-center gap-3.5 rounded-box border border-base-300 bg-base-200/50 px-4 py-3.5">
						{previewUrl ? (
							<img
								src={previewUrl}
								alt=""
								className="h-12 w-10 shrink-0 rounded-field border border-base-300 object-cover"
							/>
						) : (
							<div className="h-12 w-10 shrink-0 rounded-field border border-base-300 bg-base-300/40" />
						)}
						<div className="min-w-0">
							<p className="truncate text-sm font-medium">{summary}</p>
							<p className="mt-0.5 text-xs text-base-content/70">
								{itemCount} {itemCount === 1 ? "item" : "items"} · scanned{" "}
								{formatScannedAt(createdAt)}
							</p>
						</div>
					</div>

					<ul className="flex flex-col gap-2 text-xs text-base-content/80">
						<li className="flex gap-2.5">
							<span className="shrink-0 text-base-content/50">—</span>
							<span>
								The photo is deleted from storage. If you've thrown the paper
								away, there's no second copy.
							</span>
						</li>
						<li className="flex gap-2.5">
							<span className="shrink-0 text-base-content/50">—</span>
							<span>
								The scan stays counted against today's limit, since the reading
								already happened.
							</span>
						</li>
						<li className="flex gap-2.5">
							<span className="shrink-0 text-base-content/50">—</span>
							<span>
								Not sure yet? Keeping it for later costs nothing — an unfinished
								review stays open until it expires.
							</span>
						</li>
					</ul>

					<label className="flex cursor-pointer items-start gap-3 rounded-box border border-base-300 px-4 py-3">
						<input
							type="checkbox"
							className="checkbox checkbox-sm mt-0.5"
							checked={ack}
							onChange={(e) => setAck(e.target.checked)}
						/>
						<span className="text-sm">
							I understand the photo and the items are gone for good.
						</span>
					</label>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-4 border-t border-base-300 bg-base-200/60 px-6 py-4">
					{/* The safe default takes initial focus, not the ack checkbox. */}
					<button
						ref={keepButtonRef}
						type="button"
						className="btn btn-ghost btn-sm"
						onClick={onKeepForLater}
						disabled={isSaving}
					>
						Keep it for later
					</button>
					<div className="flex items-center gap-2">
						<button
							type="button"
							className="btn btn-outline btn-sm"
							onClick={dismiss}
							disabled={isSaving}
						>
							Cancel
						</button>
						<button
							type="button"
							className="btn btn-error btn-sm"
							onClick={onConfirm}
							disabled={!ack || isSaving}
						>
							{isSaving && (
								<span className="loading loading-spinner loading-xs" />
							)}
							Discard permanently
						</button>
					</div>
				</div>
			</div>
			{/* Click-outside dismissal — a plain button so the parent's `open`
			    stays the single source of truth, not the dialog's own close. */}
			<button
				type="button"
				className="modal-backdrop"
				aria-label="Close"
				tabIndex={-1}
				onClick={dismiss}
			/>
		</dialog>
	);
}
