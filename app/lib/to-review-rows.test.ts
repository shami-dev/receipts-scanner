import { describe, expect, it } from "vitest";
import type { FailedInboundEmail } from "./inbound-email.server";
import type { ExtractedReceiptItem } from "./openai.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";
import {
	commitTotalPaid,
	createReceiptDraft,
	updateStore,
	updateTotalPaidInput,
} from "./receipt-draft";
import {
	mapInboundEmailToFailedRow,
	mapInboundEmailToScanningRow,
	mapPendingReceiptToToReviewRow,
} from "./to-review-rows";

const NOW = new Date("2026-09-16T12:00:00.000Z");

const ITEM: ExtractedReceiptItem = {
	rawName: "Milk",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 99,
	grossPriceCents: 99,
	discountCents: 0,
	totalPriceCents: 99,
	taxClass: "reduced",
	taxRatePercent: 6,
	category: "DAIRY",
	subcategory: "Milk",
	productType: "Milk",
	pantryRelevant: true,
};

function entry(
	overrides: Partial<PendingReceiptEntry> = {},
): PendingReceiptEntry {
	return {
		id: "token-1",
		filename: "receipt.pdf",
		cloudinaryPublicId: "public-1",
		contentType: "application/pdf",
		previewUrl: "https://res.cloudinary.com/receipt.jpg",
		source: "upload",
		sourceFrom: null,
		sourceSubject: null,
		createdAt: new Date("2026-09-15T09:00:00.000Z"),
		extracted: {
			store: { name: "Continente", address: null },
			receipt: {
				transactionDate: "2026-09-15T08:30:00",
				totalPaidCents: 4599,
				currency: "EUR",
				items: [ITEM],
			},
		},
		extractionRecord: null,
		draft: null,
		...overrides,
	};
}

describe("mapPendingReceiptToToReviewRow", () => {
	it("reads store, total and item count off the extraction", () => {
		const row = mapPendingReceiptToToReviewRow(entry());
		expect(row.store).toBe("Continente");
		expect(row.totalCents).toBe(4599);
		expect(row.currency).toBe("EUR");
		expect(row.itemCount).toBe(1);
	});

	it("falls back to 'Unknown store' for a blank store name", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({
				extracted: {
					store: { name: "   ", address: null },
					receipt: entry().extracted.receipt,
				},
			}),
		);
		expect(row.store).toBe("Unknown store");
	});

	it("carries a zero total through rather than treating it as missing", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({
				extracted: {
					store: entry().extracted.store,
					receipt: { ...entry().extracted.receipt, totalPaidCents: 0 },
				},
			}),
		);
		expect(row.totalCents).toBe(0);
	});

	it("flags a totals mismatch when reconciliation failed", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({
				extracted: {
					store: entry().extracted.store,
					receipt: {
						...entry().extracted.receipt,
						reconciliation: {
							ok: false,
							failures: [{ oracle: "total", message: "doesn't add up" }],
						},
					},
				},
			}),
		);
		expect(row.totalsMismatch).toBe(true);
	});

	it("reports no totals mismatch with no reconciliation snapshot", () => {
		const row = mapPendingReceiptToToReviewRow(entry());
		expect(row.totalsMismatch).toBe(false);
	});

	it("carries the source fields through for an email-sourced row", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({
				source: "email",
				sourceFrom: "shop@example.com",
				sourceSubject: "Your receipt",
			}),
		);
		expect(row.source).toBe("email");
		expect(row.sourceFrom).toBe("shop@example.com");
		expect(row.sourceSubject).toBe("Your receipt");
	});

	it("is not in progress until it has been parked", () => {
		expect(mapPendingReceiptToToReviewRow(entry()).inProgress).toBe(false);
	});

	it("shows a parked review's edits rather than the scan", () => {
		const base = entry();
		// The scan's total was misread; the parked draft corrects it to what
		// the one line adds up to, and renames the store.
		const draft = commitTotalPaid(
			updateTotalPaidInput(
				updateStore(createReceiptDraft(base.extracted), "name", "Pingo Doce"),
				"0.99",
			),
		);
		const row = mapPendingReceiptToToReviewRow({ ...base, draft });
		expect(row.inProgress).toBe(true);
		expect(row.store).toBe("Pingo Doce");
		expect(row.totalCents).toBe(99);
		expect(row.itemCount).toBe(1);
		expect(row.totalsMismatch).toBe(false);
		expect(row.token).toBe("token-1");
	});

	it("flags a parked review whose items still don't add up", () => {
		const base = entry();
		const row = mapPendingReceiptToToReviewRow({
			...base,
			draft: createReceiptDraft(base.extracted),
		});
		// 4599 paid against one 99 line.
		expect(row.totalsMismatch).toBe(true);
	});
});

describe("mapInboundEmailToFailedRow", () => {
	function failedEmail(
		overrides: Partial<FailedInboundEmail> = {},
	): FailedInboundEmail {
		return {
			id: "email-1",
			from: "shop@example.com",
			subject: "Your receipt",
			receivedAt: NOW,
			failure: "no-attachment",
			total: 0,
			scanned: 0,
			notScanned: 0,
			reasons: {},
			alreadySaved: 0,
			preview: null,
			retryable: false,
			...overrides,
		};
	}

	const reasonOf = (overrides: Partial<FailedInboundEmail>) =>
		mapInboundEmailToFailedRow(failedEmail(overrides)).reason;

	it("says an email had no receipt attached", () => {
		expect(reasonOf({})).toEqual(["This email had no receipt attached."]);
	});

	it("names the daily limit, with Retry as the next step", () => {
		expect(
			reasonOf({ failure: "quota", total: 1, reasons: { quota: 1 } }),
		).toEqual(["You reached today's scan limit. Retry tomorrow."]);
	});

	it("names a run that stopped partway, with both ways forward", () => {
		expect(reasonOf({ failure: "transient" })).toEqual([
			"Couldn't finish reading this email. Retry, or forward it again.",
		]);
	});

	it("gives a lone failed attachment just its reason", () => {
		expect(
			reasonOf({
				failure: "attachments-failed",
				total: 1,
				notScanned: 1,
				reasons: { "not-a-receipt": 1 },
			}),
		).toEqual(["Not a receipt"]);
		expect(
			reasonOf({ failure: "attachments-failed", total: 1, alreadySaved: 1 }),
		).toEqual(["Already saved"]);
	});

	it("counts what was scanned, then why the rest weren't", () => {
		expect(
			reasonOf({
				failure: "attachments-failed",
				total: 3,
				notScanned: 2,
				reasons: { "not-a-receipt": 2 },
				alreadySaved: 1,
			}),
		).toEqual([
			"0 of 3 attachments scanned",
			"2 not receipts",
			"1 already saved",
		]);
	});

	it("calls attachments past the limit still to scan, not the limit", () => {
		expect(
			reasonOf({
				failure: "partial",
				total: 3,
				scanned: 1,
				notScanned: 1,
				reasons: { "over-limit": 1 },
				alreadySaved: 1,
			}),
		).toEqual([
			"1 of 3 attachments scanned",
			"1 still to scan",
			"1 already saved",
		]);
	});

	it("phrases every reason, singular and plural", () => {
		expect(
			reasonOf({
				failure: "partial",
				total: 16,
				scanned: 1,
				notScanned: 15,
				reasons: {
					"over-limit": 2,
					quota: 2,
					"not-a-receipt": 4,
					"too-large": 2,
					unsupported: 1,
					download: 3,
					transient: 1,
				},
			}),
		).toEqual([
			"1 of 16 attachments scanned",
			"2 still to scan",
			"2 over today's scan limit",
			"4 not receipts",
			"2 too large",
			"1 in a format we can't read",
			"3 couldn't be downloaded",
			"1 couldn't be read",
		]);
		expect(
			reasonOf({
				failure: "partial",
				total: 2,
				scanned: 1,
				reasons: { "not-a-receipt": 1 },
			}),
		).toEqual(["1 of 2 attachments scanned", "1 not a receipt"]);
	});

	it("still reads sensibly when a partial row has no reasons recorded", () => {
		expect(reasonOf({ failure: "partial", total: 2, scanned: 1 })).toEqual([
			"1 of 2 attachments scanned",
		]);
	});

	it("picks the badge from what happened", () => {
		const row = (overrides: Partial<FailedInboundEmail>) =>
			mapInboundEmailToFailedRow(failedEmail(overrides));
		expect(row({})).toMatchObject({ partial: false, nothingToScan: true });
		expect(row({ failure: "quota" })).toMatchObject({
			partial: false,
			nothingToScan: false,
		});
		expect(row({ failure: "partial", scanned: 1 })).toMatchObject({
			partial: true,
		});
		// A Retry that couldn't list the email leaves it failed, but the
		// reviews an earlier run made still exist.
		expect(row({ failure: "transient", total: 3, scanned: 1 })).toMatchObject({
			partial: true,
		});
	});

	it("carries whether a retry could help", () => {
		expect(
			mapInboundEmailToFailedRow(failedEmail({ retryable: true })).retryable,
		).toBe(true);
		expect(mapInboundEmailToFailedRow(failedEmail()).retryable).toBe(false);
	});
});

describe("mapInboundEmailToScanningRow", () => {
	const scanning = {
		id: "email-1",
		from: "shop@example.com",
		subject: "Your receipts",
		receivedAt: new Date("2026-09-29T10:00:00Z"),
	};

	it("says how many attachments are still to scan", () => {
		expect(
			mapInboundEmailToScanningRow({ ...scanning, total: 12, waiting: 7 }),
		).toEqual({
			id: "email-1",
			from: "shop@example.com",
			subject: "Your receipts",
			progress: "7 of 12 attachments still to scan",
		});
	});

	it.each([
		["before the first run has counted them", 0, 0],
		["while a Retry goes over them again", 3, 0],
	])("has no progress %s", (_, total, waiting) => {
		expect(
			mapInboundEmailToScanningRow({ ...scanning, total, waiting }).progress,
		).toBeNull();
	});
});
