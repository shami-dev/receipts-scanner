import type {
	FailedInboundEmail,
	InboundAttachmentFailure,
} from "./inbound-email.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";
import { MAX_ATTACHMENTS_PER_EMAIL } from "./receipt-upload";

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
	return {
		token: entry.id,
		filename: entry.filename,
		previewUrl: entry.previewUrl,
		fileLabel: fileLabel(entry.filename),
		store: entry.extracted.store.name.trim() || "Unknown store",
		totalCents: entry.extracted.receipt.totalPaidCents,
		currency: entry.extracted.receipt.currency,
		itemCount: entry.extracted.receipt.items.length,
		totalsMismatch:
			(entry.extracted.receipt.reconciliation?.failures.length ?? 0) > 0,
		transactionDate: entry.extracted.receipt.transactionDate,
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
	/** A Retry could turn something up — see `FailedInboundEmail.retryable`. */
	retryable: boolean;
	/** Why it needs attention, as a sentence: "No receipt attachment found". */
	reason: string;
}

/**
 * What became of the attachments that weren't scanned, as a clause after "3 of
 * 7 attachments were scanned;". Singular and plural, since a count leads each.
 * A duplicate isn't here: that receipt is already saved.
 */
const NOT_SCANNED_REASONS: Record<
	Exclude<InboundAttachmentFailure, "duplicate">,
	{ singular: string; plural: string }
> = {
	"over-limit": {
		singular: `was over the ${MAX_ATTACHMENTS_PER_EMAIL}-per-email limit`,
		plural: `were over the ${MAX_ATTACHMENTS_PER_EMAIL}-per-email limit`,
	},
	quota: {
		singular: "hit today's scan limit",
		plural: "hit today's scan limit",
	},
	"not-a-receipt": { singular: "wasn't a receipt", plural: "weren't receipts" },
	"too-large": { singular: "was too large", plural: "were too large" },
	unsupported: {
		singular: "wasn't a file we can read",
		plural: "weren't files we can read",
	},
	download: {
		singular: "couldn't be downloaded",
		plural: "couldn't be downloaded",
	},
	transient: { singular: "couldn't be read", plural: "couldn't be read" },
};

function partialReason(entry: FailedInboundEmail): string {
	const parts = (
		Object.keys(NOT_SCANNED_REASONS) as (keyof typeof NOT_SCANNED_REASONS)[]
	).flatMap((reason) => {
		const count = entry.reasons[reason] ?? 0;
		const { singular, plural } = NOT_SCANNED_REASONS[reason];
		return count > 0 ? [`${count} ${count === 1 ? singular : plural}`] : [];
	});
	const scanned = `${entry.scanned} of ${entry.total} attachments were scanned`;
	return parts.length > 0 ? `${scanned}; ${parts.join(", ")}` : scanned;
}

/** Why an email failed, in the words the To review list shows under who sent it. */
function failureReason(entry: FailedInboundEmail): string {
	switch (entry.failure) {
		case "partial":
			return partialReason(entry);
		case "no-attachment":
			return "no receipt attachment found";
		case "quota":
			return "today's scan limit was reached, forward it again tomorrow";
		case "attachments-failed":
			return "the attachment couldn't be scanned";
		case "transient":
			return "reading it stopped partway, try forwarding it again";
	}
}

function sentenceCase(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export function mapInboundEmailToFailedRow(
	entry: FailedInboundEmail,
): FailedEmailRow {
	return {
		id: entry.id,
		from: entry.from,
		subject: entry.subject,
		partial: entry.failure === "partial" || entry.scanned > 0,
		retryable: entry.retryable,
		reason: sentenceCase(failureReason(entry)),
	};
}
