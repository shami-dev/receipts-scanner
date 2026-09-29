import { describe, expect, it } from "vitest";
import type { FailedInboundEmail } from "./inbound-email.server";
import type { ExtractedReceiptItem } from "./openai.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";
import {
	mapInboundEmailToFailedRow,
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
			retryable: false,
			...overrides,
		};
	}

	const reasonOf = (overrides: Partial<FailedInboundEmail>) =>
		mapInboundEmailToFailedRow(failedEmail(overrides)).reason;

	it("says an email had no receipt attached", () => {
		expect(reasonOf({})).toBe("This email had no receipt attached.");
	});

	it("names the daily limit, with Retry as the next step", () => {
		expect(
			reasonOf({ failure: "quota", total: 1, reasons: { quota: 1 } }),
		).toBe("You reached today's scan limit. Retry tomorrow.");
	});

	it("names a run that stopped partway, with both ways forward", () => {
		expect(reasonOf({ failure: "transient" })).toBe(
			"Couldn't finish reading this email. Retry, or forward it again.",
		);
	});

	it("says why a lone attachment failed", () => {
		expect(
			reasonOf({
				failure: "attachments-failed",
				total: 1,
				notScanned: 1,
				reasons: { "not-a-receipt": 1 },
			}),
		).toBe("The attachment wasn't a receipt.");
	});

	it("says a lone attachment was already saved, not that it failed", () => {
		expect(
			reasonOf({ failure: "attachments-failed", total: 1, alreadySaved: 1 }),
		).toBe("The attachment was already saved.");
	});

	it("says why several attachments all failed", () => {
		expect(
			reasonOf({
				failure: "attachments-failed",
				total: 3,
				notScanned: 2,
				reasons: { "not-a-receipt": 2 },
				alreadySaved: 1,
			}),
		).toBe(
			"None of the 3 attachments were scanned: 2 weren't receipts, 1 was already saved.",
		);
	});

	it("says how many attachments were scanned and why the rest weren't", () => {
		expect(
			reasonOf({
				failure: "partial",
				total: 7,
				scanned: 3,
				notScanned: 4,
				reasons: { "over-limit": 2, quota: 2 },
			}),
		).toBe(
			"3 of 7 attachments were scanned; 2 were over the 5-per-email limit, 2 hit today's scan limit.",
		);
	});

	it("names an already-saved duplicate among the rest", () => {
		expect(
			reasonOf({
				failure: "partial",
				total: 3,
				scanned: 1,
				notScanned: 1,
				reasons: { quota: 1 },
				alreadySaved: 1,
			}),
		).toBe(
			"1 of 3 attachments were scanned; 1 hit today's scan limit, 1 was already saved.",
		);
	});

	it("phrases every other reason, singular and plural", () => {
		expect(
			reasonOf({
				failure: "partial",
				total: 12,
				scanned: 1,
				notScanned: 11,
				reasons: {
					"too-large": 2,
					unsupported: 1,
					download: 3,
					transient: 1,
					"not-a-receipt": 4,
				},
			}),
		).toBe(
			"1 of 12 attachments were scanned; 4 weren't receipts, 2 were too large, 1 wasn't a file we can read, 3 couldn't be downloaded, 1 couldn't be read.",
		);
	});

	it("still reads sensibly when a partial row has no reasons recorded", () => {
		expect(reasonOf({ failure: "partial", total: 2, scanned: 1 })).toBe(
			"1 of 2 attachments were scanned.",
		);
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
