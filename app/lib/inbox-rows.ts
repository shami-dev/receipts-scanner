import type { PendingReceiptEntry } from "./pending-receipt.server";

/** Fewer days than this left on a pending row surfaces an expiry hint. */
const EXPIRY_WARNING_DAYS = 7;

export interface InboxRow {
	token: string;
	filename: string;
	previewUrl: string | null;
	/** Short extension label for `FileThumb`'s fallback tile, e.g. "PDF". */
	fileLabel: string;
	/** Falls back to "Unknown store" — the extraction schema requires a name, but a row written before that held is still readable. */
	store: string;
	totalCents: number;
	currency: string;
	itemCount: number;
	needsReviewCount: number;
	/** ISO 8601, from the pending row's `transactionDate`. */
	transactionDate: string;
	/** ISO 8601, when the scan happened. */
	createdAt: string;
	expiresInDays: number;
	expiresSoon: boolean;
}

/** The short label on the tile that stands in for an unrenderable format. */
function fileLabel(name: string): string {
	const dot = name.lastIndexOf(".");
	const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : "FILE";
	return ext.slice(0, 4);
}

export function mapPendingReceiptToInboxRow(
	entry: PendingReceiptEntry,
	now: Date = new Date(),
): InboxRow {
	const expiresInDays = Math.max(
		0,
		Math.ceil((entry.expiresAt.getTime() - now.getTime()) / 86_400_000),
	);

	return {
		token: entry.id,
		filename: entry.filename,
		previewUrl: entry.previewUrl,
		fileLabel: fileLabel(entry.filename),
		store: entry.extracted.store.name.trim() || "Unknown store",
		totalCents: entry.extracted.receipt.totalPaidCents,
		currency: entry.extracted.receipt.currency,
		itemCount: entry.extracted.receipt.items.length,
		needsReviewCount:
			entry.extracted.receipt.reconciliation?.failures.length ?? 0,
		transactionDate: entry.extracted.receipt.transactionDate,
		createdAt: entry.createdAt.toISOString(),
		expiresInDays,
		expiresSoon: expiresInDays < EXPIRY_WARNING_DAYS,
	};
}
