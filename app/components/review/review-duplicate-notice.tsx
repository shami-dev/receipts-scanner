import { XCircleIcon } from "~/components/icons";
import { Banner } from "~/components/ui/banner";
import { formatCurrency, formatDate } from "~/lib/format";

interface ReviewDuplicateNoticeProps {
	/** Store name on the saved receipt this one looks like. */
	store: string;
	/** Its transaction date, straight from the loader / action payload. */
	transactionDate: Date;
	totalPaidCents: number;
	currency: string;
}

/**
 * Shown when the receipt being reviewed looks like one already in the library —
 * same shop, date and total, whatever the two photos looked like. The byte-hash
 * check upstream (`findReceiptBySourcePublicId`) only catches the identical
 * file; this catches the same receipt re-photographed, re-cropped, or
 * re-encoded (HEIC vs JPEG).
 *
 * Informational only — it carries no actions. The decision is the two controls
 * the page already has: **Discard** if it's the same receipt, **Save anyway**
 * (the primary button relabels itself while this is up) to keep both.
 *
 * `danger` colour, not `warning`: alongside `NonPurchaseCue` this is one of the
 * two cues where the likely right move is not to save, so it reads louder than
 * the "check this" amber cues.
 */
export function ReviewDuplicateNotice({
	store,
	transactionDate,
	totalPaidCents,
	currency,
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
			tone="danger"
			icon={<XCircleIcon aria-hidden className="h-5 w-5" />}
			title="You may have already saved this receipt"
			detail={
				<>
					{store} · {when} · {formatCurrency(totalPaidCents, currency)} is
					already in your library. <span className="font-medium">Discard</span>{" "}
					this one if it&apos;s the same receipt, or{" "}
					<span className="font-medium">Save anyway</span> to keep both copies.
				</>
			}
		/>
	);
}
