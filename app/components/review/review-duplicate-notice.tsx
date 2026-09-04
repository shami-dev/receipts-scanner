import { formatCurrency, formatDate } from "~/lib/format";

interface ReviewDuplicateNoticeProps {
	/** Store name on the saved receipt this one looks like. */
	store: string;
	/** Its transaction date, straight from the loader / action payload. */
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	/** Acknowledge the warning and save the receipt regardless. */
	onSaveAnyway: () => void;
	/** "This isn't a duplicate" — hide the notice, leave the draft as it is. */
	onDismiss: () => void;
	disabled?: boolean;
}

/**
 * Shown when the receipt being reviewed looks like one already in the library —
 * same shop, date and total, whatever the two photos looked like. The byte-hash
 * check upstream (`findReceiptBySourcePublicId`) only catches the identical
 * file; this catches the same receipt re-photographed, re-cropped, or
 * re-encoded (HEIC vs JPEG).
 *
 * Never blocks the save: "Save anyway" goes straight through, "Not a duplicate"
 * just hides this. Modelled on `ReconciliationCue` — an `<output>`, so it is
 * announced when it appears.
 */
export function ReviewDuplicateNotice({
	store,
	transactionDate,
	totalPaidCents,
	currency,
	onSaveAnyway,
	onDismiss,
	disabled,
}: ReviewDuplicateNoticeProps) {
	// Read the stored date as printed, not in the viewer's timezone — the
	// `timeZone: "UTC"` convention the rest of the app uses for receipt dates.
	const when = formatDate(new Date(transactionDate), undefined, {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	});

	return (
		<output className="block rounded-box border border-warning/40 bg-warning/10 px-5 py-4">
			<p className="text-sm font-medium">
				You may have already saved this receipt
			</p>
			<p className="mt-1 max-w-prose text-xs text-base-content/70">
				{store} · {when} · {formatCurrency(totalPaidCents, currency)} is already
				in your library. Saving this one adds a second copy.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<button
					type="button"
					className="btn btn-warning btn-xs"
					onClick={onSaveAnyway}
					disabled={disabled}
				>
					Save anyway
				</button>
				<button
					type="button"
					className="btn btn-ghost btn-xs"
					onClick={onDismiss}
					disabled={disabled}
				>
					Not a duplicate
				</button>
			</div>
		</output>
	);
}
