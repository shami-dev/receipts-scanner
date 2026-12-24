import { WarningIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { DiscardOrKeepActions } from "./discard-or-keep-actions";

interface ReviewDuplicateNoticeProps {
	/** Store name on the saved receipt this one looks like. */
	store: string;
	/** Its transaction date, straight from the loader / action payload. */
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
	/** Throw this scan away — the page's existing discard flow. Omitted in the demo. */
	onDiscard?: () => void;
	/** Not a duplicate: dismiss the notice and carry on reviewing. */
	onKeepReviewing: () => void;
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
 * Carries the same Discard / Keep reviewing pair as the other discard cues
 * (`DiscardOrKeepActions`). It never offers a save of its own — a "Save anyway"
 * here saved a scan nobody had reviewed. Keep reviewing only dismisses it; the
 * page's plain Save, whenever it comes, is what acknowledges the duplicate.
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
	onKeepReviewing,
	isSaving,
}: ReviewDuplicateNoticeProps) {
	// `formatReceiptDate` reads the stored date in UTC, as printed, and keeps
	// the year four digits — the convention for every receipt date.
	const when = formatReceiptDate(transactionDate, { weekday: undefined });

	return (
		<Banner
			tone="warning"
			icon={<WarningIcon aria-hidden className="h-5 w-5" />}
			title="You may have already saved this receipt"
			detail={`${store} · ${when} · ${formatCurrency(totalPaidCents, currency)} is already in your receipts.`}
			actions={
				<DiscardOrKeepActions
					onDiscard={onDiscard}
					onKeepReviewing={onKeepReviewing}
					disabled={isSaving}
				/>
			}
		/>
	);
}
