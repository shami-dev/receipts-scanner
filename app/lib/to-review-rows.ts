import type {
	FailedInboundEmail,
	InboundAttachmentFailure,
	ScanningInboundEmail,
} from "./inbound-email.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";
import { splitDepositLines } from "./receipt-deposits";
import { reconcileDraft } from "./review-reconciliation";

export interface ToReviewRow {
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
	/** The reconciliation checks failed — items, subtotal and total paid disagree. */
	totalsMismatch: boolean;
	/** Parked part-way with "Review later": the row shows the edits, not the scan. */
	inProgress: boolean;
	/** ISO 8601, from the pending row's `transactionDate`. */
	transactionDate: string;
	/** ISO 8601, when the scan happened. */
	createdAt: string;
	/** How this row came to exist. */
	source: "upload" | "email";
	/** The sender's address, for an `"email"`-sourced row. */
	sourceFrom: string | null;
	/** The email's subject line, for an `"email"`-sourced row. */
	sourceSubject: string | null;
}

/** The short label on the tile that stands in for an unrenderable format. */
function fileLabel(name: string): string {
	const dot = name.lastIndexOf(".");
	const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : "FILE";
	return ext.slice(0, 4);
}

export function mapPendingReceiptToToReviewRow(
	entry: PendingReceiptEntry,
): ToReviewRow {
	const { draft } = entry;
	if (draft) {
		return {
			...rowBase(entry),
			store: draft.store.name.trim() || "Unknown store",
			totalCents: draft.totalPaidCents,
			currency: draft.currency,
			itemCount: draft.items.length,
			// The review page's own live check, over the edits — the scan's
			// stored verdict says nothing about lines the user has since fixed.
			totalsMismatch: !reconcileDraft(draft).matches,
			inProgress: true,
			transactionDate: draft.transactionDate,
		};
	}
	return {
		...rowBase(entry),
		store: entry.extracted.store.name.trim() || "Unknown store",
		totalCents: entry.extracted.receipt.totalPaidCents,
		currency: entry.extracted.receipt.currency,
		// Without deposit lines, which a row scanned before they were kept
		// apart still has among its items — the count review will show.
		itemCount: splitDepositLines(entry.extracted.receipt.items).items.length,
		totalsMismatch:
			(entry.extracted.receipt.reconciliation?.failures.length ?? 0) > 0,
		inProgress: false,
		transactionDate: entry.extracted.receipt.transactionDate,
	};
}

/** The fields a row takes from the pending row itself, parked or not. */
function rowBase(entry: PendingReceiptEntry) {
	return {
		token: entry.id,
		filename: entry.filename,
		previewUrl: entry.previewUrl,
		fileLabel: fileLabel(entry.filename),
		createdAt: entry.createdAt.toISOString(),
		source: entry.source,
		sourceFrom: entry.sourceFrom,
		sourceSubject: entry.sourceSubject,
	};
}

/** One `/to-review` row for an email that produced no review. */
export interface FailedEmailRow {
	id: string;
	from: string;
	subject: string | null;
	/**
	 * Some attachments became reviews; the rest need a look. True for an
	 * email a Retry left failed, too, when an earlier run had scanned some.
	 */
	partial: boolean;
	/** The email had no attachment to scan at all. */
	nothingToScan: boolean;
	/** A plain-text excerpt of the message, when the email had nothing to scan. */
	preview: string | null;
	/** A Retry could turn something up — see `FailedInboundEmail.retryable`. */
	retryable: boolean;
	/**
	 * Why it needs attention: one sentence ("This email had no receipt
	 * attached."), or short parts the row joins with " · " ("1 of 3
	 * attachments scanned", "1 still to scan"), like a receipt row's details.
	 */
	reason: string[];
}

/**
 * What became of the attachments that weren't scanned, each as a short part
 * after "1 of 3 attachments scanned". `one` for a count of 1, `many` otherwise.
 *
 * Over the per-email limit reads as "still to scan": the limit is ours, not
 * something the user can act on, and Retry scans them.
 */
const NOT_SCANNED: Record<
	InboundAttachmentFailure,
	{ one: string; many: string }
> = {
	"over-limit": { one: "still to scan", many: "still to scan" },
	quota: { one: "over today's scan limit", many: "over today's scan limit" },
	"not-a-receipt": { one: "not a receipt", many: "not receipts" },
	"too-large": { one: "too large", many: "too large" },
	unsupported: {
		one: "in a format we can't read",
		many: "in a format we can't read",
	},
	download: { one: "couldn't be downloaded", many: "couldn't be downloaded" },
	transient: { one: "couldn't be read", many: "couldn't be read" },
	duplicate: { one: "already saved", many: "already saved" },
};

/** Each reason an attachment wasn't scanned, with its count, in `NOT_SCANNED` order. */
function notScanned(
	entry: FailedInboundEmail,
): { count: number; label: string }[] {
	const counts: Partial<Record<InboundAttachmentFailure, number>> = {
		...entry.reasons,
		duplicate: entry.alreadySaved,
	};
	return (Object.keys(NOT_SCANNED) as InboundAttachmentFailure[]).flatMap(
		(reason) => {
			const count = counts[reason] ?? 0;
			const { one, many } = NOT_SCANNED[reason];
			return count > 0 ? [{ count, label: count === 1 ? one : many }] : [];
		},
	);
}

function sentenceCase(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Some or all attachments failed: how many were scanned, then why the rest
 * weren't. A lone attachment is just its reason ("Not a receipt").
 */
function attachmentParts(entry: FailedInboundEmail): string[] {
	const groups = notScanned(entry);
	if (entry.total === 1 && groups.length === 1) {
		return [sentenceCase(groups[0].label)];
	}
	return [
		`${entry.scanned} of ${entry.total} attachments scanned`,
		...groups.map(({ count, label }) => `${count} ${label}`),
	];
}

/**
 * Why an email needs attention, as the To review list shows it under who sent
 * it. The messages with a next step are full sentences that name it — a Retry
 * button sits beside most of them.
 */
function failureReason(entry: FailedInboundEmail): string[] {
	switch (entry.failure) {
		case "partial":
		case "attachments-failed":
			return attachmentParts(entry);
		case "no-attachment":
			return ["This email had no receipt attached."];
		case "quota":
			return ["You reached today's scan limit. Retry tomorrow."];
		case "transient":
			return [
				"Couldn't finish reading this email. Retry, or forward it again.",
			];
	}
}

export function mapInboundEmailToFailedRow(
	entry: FailedInboundEmail,
): FailedEmailRow {
	return {
		id: entry.id,
		from: entry.from,
		subject: entry.subject,
		partial: entry.failure === "partial" || entry.scanned > 0,
		nothingToScan: entry.failure === "no-attachment",
		retryable: entry.retryable,
		preview: entry.preview,
		reason: failureReason(entry),
	};
}

/** One `/to-review` row for an email whose attachments are still being scanned. */
export interface ScanningEmailRow {
	id: string;
	from: string;
	subject: string | null;
	/**
	 * "7 of 12 attachments still to scan", or null when none are waiting on a
	 * later run — the first run hasn't counted them yet, or a Retry is going.
	 */
	progress: string | null;
}

export function mapInboundEmailToScanningRow(
	entry: ScanningInboundEmail,
): ScanningEmailRow {
	return {
		id: entry.id,
		from: entry.from,
		subject: entry.subject,
		progress:
			entry.waiting > 0
				? `${entry.waiting} of ${entry.total} attachments still to scan`
				: null,
	};
}
