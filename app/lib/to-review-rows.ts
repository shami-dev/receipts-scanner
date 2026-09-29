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
	/** The email had no attachment to scan at all. */
	nothingToScan: boolean;
	/** A Retry could turn something up — see `FailedInboundEmail.retryable`. */
	retryable: boolean;
	/** Why it needs attention, as a sentence: "No receipt attachment found". */
	reason: string;
}

/**
 * What became of the attachments that weren't scanned, as a clause after "3 of
 * 7 attachments were scanned;". Singular and plural, since a count leads each.
 * A duplicate is phrased separately ("was already saved"): it isn't a failure.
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

type NotScanned = { count: number; singular: string; plural: string };

/** Why each unscanned attachment wasn't, in the order the copy names them. */
function notScanned(entry: FailedInboundEmail): NotScanned[] {
	const groups = (
		Object.keys(NOT_SCANNED_REASONS) as (keyof typeof NOT_SCANNED_REASONS)[]
	).map((reason) => ({
		count: entry.reasons[reason] ?? 0,
		...NOT_SCANNED_REASONS[reason],
	}));
	groups.push({
		count: entry.alreadySaved,
		singular: "was already saved",
		plural: "were already saved",
	});
	return groups.filter((group) => group.count > 0);
}

/** "2 weren't receipts, 1 was already saved" */
function clauses(groups: NotScanned[]): string {
	return groups
		.map(
			({ count, singular, plural }) =>
				`${count} ${count === 1 ? singular : plural}`,
		)
		.join(", ");
}

function partialReason(entry: FailedInboundEmail): string {
	const groups = notScanned(entry);
	const scanned = `${entry.scanned} of ${entry.total} attachments were scanned`;
	return groups.length > 0 ? `${scanned}; ${clauses(groups)}.` : `${scanned}.`;
}

/**
 * Every attachment failed. One attachment reads as its own reason ("The
 * attachment wasn't a receipt."); several name how many, and why.
 */
function allFailedReason(entry: FailedInboundEmail): string {
	const groups = notScanned(entry);
	if (entry.total === 1 && groups.length === 1) {
		return `The attachment ${groups[0].singular}.`;
	}
	const none = `None of the ${entry.total} attachments were scanned`;
	return groups.length > 0 ? `${none}: ${clauses(groups)}.` : `${none}.`;
}

/**
 * Why an email needs attention, as the To review list shows it under who sent
 * it. Always full sentences: a Retry button sits beside most of them, so the
 * next step can name it.
 */
function failureReason(entry: FailedInboundEmail): string {
	switch (entry.failure) {
		case "partial":
			return partialReason(entry);
		case "no-attachment":
			return "This email had no receipt attached.";
		case "quota":
			return "You reached today's scan limit. Retry tomorrow.";
		case "attachments-failed":
			return allFailedReason(entry);
		case "transient":
			return "Couldn't finish reading this email. Retry, or forward it again.";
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
		reason: failureReason(entry),
	};
}
