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
			retryable: false,
			...overrides,
		};
	}

	it("names the missing-attachment reason", () => {
		const row = mapInboundEmailToFailedRow(failedEmail());
		expect(row.reason).toBe("No receipt attachment found");
	});

	it("names the quota reason with its own next step", () => {
		const row = mapInboundEmailToFailedRow(failedEmail({ failure: "quota" }));
		expect(row.reason).toContain("forward it again tomorrow");
	});

	it("names the attachments-failed reason", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "attachments-failed" }),
		);
		expect(row.reason).toContain("couldn't be scanned");
	});

	it("names the transient reason", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "transient" }),
		);
		expect(row.reason).toContain("Reading it stopped partway");
	});

	it("marks only a partial email as partial", () => {
		expect(mapInboundEmailToFailedRow(failedEmail()).partial).toBe(false);
		expect(
			mapInboundEmailToFailedRow(
				failedEmail({
					failure: "partial",
					scanned: 1,
					notScanned: 1,
					reasons: { quota: 1 },
				}),
			).partial,
		).toBe(true);
	});

	it("says how many attachments were scanned and why the rest weren't", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({
				failure: "partial",
				total: 7,
				scanned: 3,
				notScanned: 4,
				reasons: { "over-limit": 2, quota: 2 },
			}),
		);
		expect(row.reason).toBe(
			"3 of 7 attachments were scanned; 2 were over the 5-per-email limit, 2 hit today's scan limit",
		);
	});

	it("uses the singular for a single attachment", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({
				failure: "partial",
				total: 2,
				scanned: 1,
				notScanned: 1,
				reasons: { "not-a-receipt": 1 },
			}),
		);
		expect(row.reason).toBe(
			"1 of 2 attachments were scanned; 1 wasn't a receipt",
		);
	});

	it("counts an already-saved duplicate in the total", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({
				failure: "partial",
				total: 7,
				scanned: 3,
				notScanned: 3,
				reasons: { quota: 3 },
			}),
		);
		expect(row.reason).toContain("3 of 7 attachments were scanned");
	});

	it("phrases every other reason, singular and plural", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({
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
		);
		expect(row.reason).toBe(
			"1 of 12 attachments were scanned; 4 weren't receipts, 2 were too large, 1 wasn't a file we can read, 3 couldn't be downloaded, 1 couldn't be read",
		);
	});

	it("still reads sensibly when a partial row has no reasons recorded", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "partial", total: 2, scanned: 1 }),
		);
		expect(row.reason).toBe("1 of 2 attachments were scanned");
	});

	it("keeps the partly-scanned badge on a failed email that scanned some", () => {
		// A Retry that couldn't list the email leaves it failed, but the
		// reviews an earlier run made still exist.
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "transient", total: 3, scanned: 1 }),
		);
		expect(row.partial).toBe(true);
	});

	it("carries whether a retry could help", () => {
		expect(
			mapInboundEmailToFailedRow(failedEmail({ retryable: true })).retryable,
		).toBe(true);
		expect(mapInboundEmailToFailedRow(failedEmail()).retryable).toBe(false);
	});
});
