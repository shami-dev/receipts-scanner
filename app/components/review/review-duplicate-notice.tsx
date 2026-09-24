import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { formatCurrency, formatDate } from "~/lib/format";

interface ReviewDuplicateNoticeProps {
	/** Store name on the saved receipt this one looks like. */
	store: string;
	/** Its transaction date, straight from the loader / action payload. */
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	/** Throw this scan away — the page's existing discard flow. */
	onDiscard: () => void;
	/** A save (or a discard) is already in flight; freeze both actions. */
	isSaving: boolean;
}

/**
 * Shown when the receipt being reviewed looks like one already in the library —
 * same shop, date and total, whatever the two photos looked like. The byte-hash
 * check upstream (`findReceiptBySourcePublicId`) only catches the identical
 * file; this catches the same receipt re-photographed, re-cropped, or
 * re-encoded (HEIC vs JPEG).
 *
 * Carries its own Discard and Save anyway actions — Discard opens the page's
 * existing confirmation dialog, Save anyway is a plain `type="submit"` inside
 * the review form, which the form's own submit handler already treats as an
 * acknowledged duplicate.
 *
 * `warning` colour, like `NonPurchaseCue` and `NonFoodReceiptCue`: never
 * blocks Save, so it reads as "check this" rather than "can't save".
 */
export function ReviewDuplicateNotice({
	store,
	transactionDate,
	totalPaidCents,
	currency,
	onDiscard,
	isSaving,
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
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="You may have already saved this receipt"
			detail={`${store} · ${when} · ${formatCurrency(totalPaidCents, currency)} is already in your library.`}
			actions={
				<>
					<button
						type="button"
						className="btn btn-error btn-sm"
						onClick={onDiscard}
						disabled={isSaving}
					>
						Discard this scan
					</button>
					<button
						type="submit"
						className="btn btn-ghost btn-sm"
						disabled={isSaving}
					>
						Save anyway
					</button>
				</>
			}
		/>
	);
}
