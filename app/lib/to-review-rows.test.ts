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
		expiresAt: new Date("2026-10-15T09:00:00.000Z"),
		extracted: {
			store: { name: "Continente", address: null },
			receipt: {
				transactionDate: "2026-09-15T08:30:00",
				totalPaidCents: 4599,
				currency: "EUR",
				items: [ITEM],
			},
		},
		...overrides,
	};
}

describe("mapPendingReceiptToToReviewRow", () => {
	it("reads store, total and item count off the extraction", () => {
		const row = mapPendingReceiptToToReviewRow(entry(), NOW);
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
			NOW,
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
			NOW,
		);
		expect(row.totalCents).toBe(0);
	});

	it("counts reconciliation failures as needing a look", () => {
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
			NOW,
		);
		expect(row.needsReviewCount).toBe(1);
	});

	it("defaults needsReviewCount to 0 with no reconciliation snapshot", () => {
		const row = mapPendingReceiptToToReviewRow(entry(), NOW);
		expect(row.needsReviewCount).toBe(0);
	});

	it("is not expiring soon with three weeks left", () => {
		const row = mapPendingReceiptToToReviewRow(entry(), NOW);
		expect(row.expiresSoon).toBe(false);
		expect(row.expiresInDays).toBeGreaterThan(7);
	});

	it("flags an expiry inside the 7-day warning window", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({ expiresAt: new Date("2026-09-20T12:00:00.000Z") }),
			NOW,
		);
		expect(row.expiresSoon).toBe(true);
		expect(row.expiresInDays).toBe(4);
	});

	it("floors expiresInDays at 0 for a row past its expiry", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({ expiresAt: new Date("2026-09-10T12:00:00.000Z") }),
			NOW,
		);
		expect(row.expiresInDays).toBe(0);
		expect(row.expiresSoon).toBe(true);
	});

	it("carries the source fields through for an email-sourced row", () => {
		const row = mapPendingReceiptToToReviewRow(
			entry({
				source: "email",
				sourceFrom: "shop@example.com",
				sourceSubject: "Your receipt",
			}),
			NOW,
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
			...overrides,
		};
	}

	it("names the sender and the missing-attachment reason", () => {
		const row = mapInboundEmailToFailedRow(failedEmail());
		expect(row.message).toBe(
			"Email from shop@example.com — no receipt attachment found",
		);
	});

	it("names the quota reason with its own next step", () => {
		const row = mapInboundEmailToFailedRow(failedEmail({ failure: "quota" }));
		expect(row.message).toContain("forward it again tomorrow");
	});

	it("names the attachments-failed reason", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "attachments-failed" }),
		);
		expect(row.message).toContain("couldn't be scanned");
	});

	it("names the transient reason", () => {
		const row = mapInboundEmailToFailedRow(
			failedEmail({ failure: "transient" }),
		);
		expect(row.message).toContain("something went wrong");
	});
});
