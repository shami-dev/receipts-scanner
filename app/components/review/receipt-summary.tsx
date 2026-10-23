import { TotalsBadge } from "~/components/review/review-totals-footer";
import { Badge } from "~/components/ui/badge";
import { formatReceiptDate } from "~/lib/format";
import type { SummaryDateStatus } from "~/lib/review-date-plausibility";
import type { TotalsStatus } from "~/lib/review-reconciliation";

interface ReceiptSummaryProps {
	storeName: string;
	address: string | null;
	/** ISO 8601 string. */
	transactionDate: string;
	/**
	 * Mirrors the date cue below the fields (`summaryDateStatus`), so a date
	 * that can't be saved or looks wrong isn't printed in plain ink beside
	 * "Totals match". The read-only page passes `"ok"`: a saved date is
	 * always in range.
	 */
	dateStatus: SummaryDateStatus;
	/** The total as it should read, e.g. "€21.87" or "no total". */
	totalText: string;
	/** A gap the reviewer has marked correct shows no badge. */
	totalsStatus: TotalsStatus;
	currency: string;
}

const DATE_INK: Record<SummaryDateStatus, string> = {
	ok: "",
	warning: "text-warning",
	error: "text-error",
};

/**
 * A receipt at a glance, one idea per line: the store with its address
 * directly under it in small muted type, then the date in full ink, then the
 * total with the totals badge beside it. The address and the date used to
 * share one size and colour on consecutive lines, and read as a single line
 * that happened to wrap; now the address belongs to the store and the date
 * stands on its own. A questioned date is highlighted rather than hidden —
 * it is the value the cue is about, and this card is what's read first: error
 * ink and "Can't be saved" for a year Save refuses, warning ink and "Check
 * the date" for one that only looks wrong.
 *
 * Spans only, so it can sit inside the review details panel's toggle button
 * as well as on the read-only receipt page.
 */
export function ReceiptSummary({
	storeName,
	address,
	transactionDate,
	dateStatus,
	totalText,
	totalsStatus,
	currency,
}: ReceiptSummaryProps) {
	const trimmedAddress = address?.trim();
	return (
		<span className="flex min-w-0 flex-col gap-2">
			<span className="flex min-w-0 flex-col">
				<span className="break-words font-medium text-base">
					{storeName.trim() || "No store"}
				</span>
				{trimmedAddress && (
					<span className="break-words text-xs text-base-content/70">
						{trimmedAddress}
					</span>
				)}
			</span>
			<span className="flex flex-col gap-1">
				<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
					<span className={DATE_INK[dateStatus] || undefined}>
						{formatReceiptDate(transactionDate, { weekday: undefined })}
					</span>
					{dateStatus === "error" && (
						<Badge tone="danger">Can't be saved</Badge>
					)}
					{dateStatus === "warning" && (
						<Badge tone="warning">Check the date</Badge>
					)}
				</span>
				<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
					<span className="font-medium font-mono">{totalText}</span>
					{totalsStatus.kind !== "dismissed" && (
						<TotalsBadge status={totalsStatus} currency={currency} />
					)}
				</span>
			</span>
		</span>
	);
}
