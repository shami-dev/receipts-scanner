import { describe, expect, it } from "vitest";
import { mapPendingReceiptToInboxRow } from "./inbox-rows";
import type { ExtractedReceiptItem } from "./openai.server";
import type { PendingReceiptEntry } from "./pending-receipt.server";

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

describe("mapPendingReceiptToInboxRow", () => {
	it("reads store, total and item count off the extraction", () => {
		const row = mapPendingReceiptToInboxRow(entry(), NOW);
		expect(row.store).toBe("Continente");
		expect(row.totalCents).toBe(4599);
		expect(row.currency).toBe("EUR");
		expect(row.itemCount).toBe(1);
	});

	it("falls back to 'Unknown store' for a blank store name", () => {
		const row = mapPendingReceiptToInboxRow(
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
		const row = mapPendingReceiptToInboxRow(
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
		const row = mapPendingReceiptToInboxRow(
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
		const row = mapPendingReceiptToInboxRow(entry(), NOW);
		expect(row.needsReviewCount).toBe(0);
	});

	it("is not expiring soon with three weeks left", () => {
		const row = mapPendingReceiptToInboxRow(entry(), NOW);
		expect(row.expiresSoon).toBe(false);
		expect(row.expiresInDays).toBeGreaterThan(7);
	});

	it("flags an expiry inside the 7-day warning window", () => {
		const row = mapPendingReceiptToInboxRow(
			entry({ expiresAt: new Date("2026-09-20T12:00:00.000Z") }),
			NOW,
		);
		expect(row.expiresSoon).toBe(true);
		expect(row.expiresInDays).toBe(4);
	});

	it("floors expiresInDays at 0 for a row past its expiry", () => {
		const row = mapPendingReceiptToInboxRow(
			entry({ expiresAt: new Date("2026-09-10T12:00:00.000Z") }),
			NOW,
		);
		expect(row.expiresInDays).toBe(0);
		expect(row.expiresSoon).toBe(true);
	});
});
