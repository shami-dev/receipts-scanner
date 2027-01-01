import type { FoodPicture } from "~/lib/foods";
import { formatCurrency, formatReceiptDate } from "~/lib/format";
import { itemLook } from "~/lib/item-look";
import { type ReceiptDraft, toDateInputValue } from "~/lib/receipt-draft";
import { type ReviewFacts, reviewState } from "~/lib/review-questions";
import { displayStoreName, normalizeStoreName } from "~/lib/store-name";
import type {
	FailedInboundEmail,
	InboundAttachmentFailure,
	ScanningInboundEmail,
} from "./inbound-email.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";

/** What a ticket says about its receipt, at its foot. */
export type TicketStatus =
	| { kind: "ready"; label: string }
	/** Parked part-way with "Later". */
	| { kind: "parked"; label: string }
	/** Something to check, and what. */
	| { kind: "look"; label: string };

/** A waiting receipt, as the To review page hangs it up. */
export interface ReviewTicket {
	token: string;
	/** As it is printed for reading: "Larkmoor Market". */
	store: string;
	/** ISO 8601, for a question that names the receipt. */
	transactionDate: string;
	/** "30 Dec", with the year once it isn't this one. */
	day: string;
	total: string;
	itemCount: number;
	/** What was bought, in the receipt's order, as far as there is room. */
	pictures: FoodPicture[];
	/** How many more there are. */
	morePictures: number;
	status: TicketStatus;
	/** Who sent it, for one that came by email. */
	emailedFrom: string | null;
}

/** A waiting receipt with the form it opens to, and what is known about it. */
export interface WaitingReview {
	entry: PendingReceiptEntry;
	draft: ReceiptDraft;
	facts: ReviewFacts;
}

/** Four rows of four, on the narrowest ticket. */
const MAX_PICTURES = 16;

/**
 * The tickets of the To review page, in its order. Each one's status is what
 * its own page asks, so the two always agree, and "ready" is exactly what can
 * be saved without opening it.
 */
export function reviewTickets(
	waiting: readonly WaitingReview[],
	now: Date = new Date(),
): ReviewTicket[] {
	const seen = new Set<string>();
	return waiting.map(({ entry, draft, facts }) => {
		const key = purchaseKey(draft);
		const isRepeat = seen.has(key);
		seen.add(key);
		const { items } = draft;
		const shown = items.length > MAX_PICTURES ? MAX_PICTURES - 1 : items.length;
		return {
			token: entry.id,
			store: displayStoreName(draft.store.name.trim()) || "Unknown store",
			transactionDate: draft.transactionDate,
			day: ticketDay(draft.transactionDate, now),
			total: formatCurrency(draft.totalPaidCents, draft.currency),
			itemCount: items.length,
			pictures: items.slice(0, shown).map(({ item }) => itemLook(item).picture),
			morePictures: items.length - shown,
			status: entry.draft
				? { kind: "parked", label: "In progress" }
				: ticketStatus(draft, facts, isRepeat),
			emailedFrom: entry.source === "email" ? entry.sourceFrom : null,
		};
	});
}

/** Two waiting receipts with the same one are probably two photos of a receipt. */
const purchaseKey = (draft: ReceiptDraft): string =>
	[
		normalizeStoreName(draft.store.name),
		toDateInputValue(draft.transactionDate),
		draft.totalPaidCents,
		draft.currency,
	].join("|");

/** "30 Dec", with the year once it isn't this one. */
export function ticketDay(isoDate: string, now: Date): string {
	const isThisYear = isoDate.startsWith(`${now.getUTCFullYear()}-`);
	return formatReceiptDate(isoDate, {
		weekday: undefined,
		month: "short",
		year: isThisYear ? undefined : "numeric",
	});
}

function ticketStatus(
	draft: ReceiptDraft,
	facts: ReviewFacts,
	isRepeat: boolean,
): TicketStatus {
	const { toCheck, questions, isReady } = reviewState(draft, facts);
	const look = (label: string): TicketStatus => ({ kind: "look", label });
	if (questions.some(({ kind }) => kind === "duplicate")) {
		return look("Saved twice?");
	}
	if (isRepeat) return look("Waiting twice?");
	if (isReady) return { kind: "ready", label: "Totals match" };
	const [first] = questions;
	return toCheck === 1 && first?.kind === "total"
		? look(gapLabel(first.gapCents, draft.currency))
		: look(`${Math.max(toCheck, 1)} to check`);
}

/** "€2.45 missing", or "€2.45 too much" when the items cost more than was paid. */
export const gapLabel = (gapCents: number, currency: string): string =>
	`${formatCurrency(Math.abs(gapCents), currency)} ${gapCents > 0 ? "missing" : "too much"}`;

/** One `/to-review` row for an email that produced no review. */
export interface FailedEmailRow {
	id: string;
	from: string;
	subject: string | null;
	/** When it came: "30 Dec". */
	day: string;
	/** What became of it, and whether anything came of it at all. */
	label: string;
	isLost: boolean;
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
			return ["You reached today's scan limit. Try again tomorrow."];
		case "transient":
			return [
				"Couldn't finish reading this email. Try once more, or forward it again.",
			];
	}
}

export function mapInboundEmailToFailedRow(
	entry: FailedInboundEmail,
	now: Date = new Date(),
): FailedEmailRow {
	// Some attachments became reviews. True for an email a Retry left failed,
	// too, when an earlier run had scanned some.
	const isPartial = entry.failure === "partial" || entry.scanned > 0;
	return {
		id: entry.id,
		from: entry.from,
		subject: entry.subject,
		day: ticketDay(entry.receivedAt.toISOString(), now),
		label: isPartial
			? "Partly read"
			: entry.failure === "no-attachment"
				? "Nothing on it"
				: "Not scanned",
		isLost: !isPartial,
		retryable: entry.retryable,
		preview: entry.preview,
		reason: failureReason(entry),
	};
}

/** One `/to-review` row for an email whose attachments are still being scanned. */
export interface ScanningEmailRow {
	id: string;
	from: string;
	day: string;
	/**
	 * "7 of 12 attachments still to scan", or null when none are waiting on a
	 * later run — the first run hasn't counted them yet, or a Retry is going.
	 */
	progress: string | null;
}

export function mapInboundEmailToScanningRow(
	entry: ScanningInboundEmail,
	now: Date = new Date(),
): ScanningEmailRow {
	return {
		id: entry.id,
		from: entry.from,
		day: ticketDay(entry.receivedAt.toISOString(), now),
		progress:
			entry.waiting > 0
				? `${entry.waiting} of ${entry.total} attachments still to scan`
				: null,
	};
}
