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
import type { ReviewFacts } from "./review-questions";
import {
	mapInboundEmailToFailedRow,
	mapInboundEmailToScanningRow,
	reviewTickets,
	type WaitingReview,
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
	subcategory: "Milk & Cream",
	productType: "Whole milk",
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

const NOTHING_ELSE: ReviewFacts = {
	duplicate: null,
	dateSwap: null,
	isPurchase: true,
};

function waiting(
	overrides: Partial<PendingReceiptEntry> = {},
	facts: Partial<ReviewFacts> = {},
): WaitingReview {
	const row = entry(overrides);
	return {
		entry: row,
		draft: row.draft ?? createReceiptDraft(row.extracted),
		facts: { ...NOTHING_ELSE, ...facts },
	};
}

/** A waiting receipt with this total and these items, on a day of its own. */
function scanned(
	totalPaidCents: number,
	items: ExtractedReceiptItem[] = [ITEM],
	store = "LARKMOOR MARKET",
): Partial<PendingReceiptEntry> {
	const { receipt } = entry().extracted;
	return {
		extracted: {
			store: { name: store, address: null },
			receipt: { ...receipt, totalPaidCents, items },
		},
	};
}

const ticketOf = (...args: Parameters<typeof waiting>) =>
	reviewTickets([waiting(...args)], NOW)[0];

describe("reviewTickets", () => {
	it("says where, when, how much and what was bought", () => {
		expect(ticketOf(scanned(99))).toEqual({
			token: "token-1",
			store: "Larkmoor Market",
			transactionDate: "2026-09-15T08:30:00",
			day: "15 Sept",
			total: "€0.99",
			itemCount: 1,
			pictures: ["milk"],
			morePictures: 0,
			status: { kind: "ready", label: "Totals match" },
			emailedFrom: null,
		});
	});

	it("falls back to 'Unknown store' for a blank store name", () => {
		expect(ticketOf(scanned(99, [ITEM], "  ")).store).toBe("Unknown store");
	});

	it("names the year of a receipt from another one", () => {
		const later = new Date("2027-01-02T12:00:00.000Z");
		expect(reviewTickets([waiting()], later)[0].day).toBe("15 Sept 2026");
	});

	it("counts what doesn't fit instead of drawing it", () => {
		const items = (count: number) => Array.from({ length: count }, () => ITEM);
		const full = ticketOf(scanned(99 * 16, items(16)));
		expect([full.pictures.length, full.morePictures]).toEqual([16, 0]);
		const over = ticketOf(scanned(99 * 18, items(18)));
		expect([over.pictures.length, over.morePictures]).toEqual([15, 3]);
	});

	it("carries who emailed it", () => {
		expect(
			ticketOf({ source: "email", sourceFrom: "store@example.com" })
				.emailedFrom,
		).toBe("store@example.com");
	});

	it.each([
		["what is missing", 344, "€2.45 missing"],
		["what is too much", 49, "€0.50 too much"],
	])("says %s when that is all there is to check", (_, total, label) => {
		expect(ticketOf(scanned(total)).status).toEqual({ kind: "look", label });
	});

	it("counts when there is more to check", () => {
		const unsure = { ...ITEM, scanPick: { productId: null } };
		expect(ticketOf(scanned(99, [unsure])).status.label).toBe("1 to check");
		expect(ticketOf(scanned(344, [unsure])).status.label).toBe("2 to check");
	});

	it("asks about a second copy, saved already or waiting as well", () => {
		const twin = { id: "r1", transactionDate: NOW };
		expect(ticketOf(scanned(99), { duplicate: twin }).status.label).toBe(
			"Saved twice?",
		);
		// Only the later one: saving the first is fine.
		const twice = reviewTickets(
			[waiting(scanned(99)), waiting(scanned(99))],
			NOW,
		);
		expect(twice.map(({ status }) => status.label)).toEqual([
			"Totals match",
			"Waiting twice?",
		]);
	});

	it("shows a parked review's edits, and that it was begun", () => {
		const { extracted } = entry(scanned(4599));
		const draft = commitTotalPaid(
			updateTotalPaidInput(
				updateStore(createReceiptDraft(extracted), "name", "Quillmere"),
				"0.99",
			),
		);
		expect(ticketOf({ extracted, draft })).toMatchObject({
			store: "Quillmere",
			total: "€0.99",
			status: { kind: "parked", label: "In progress" },
		});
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

	it("names the daily limit, and when to try again", () => {
		expect(
			reasonOf({ failure: "quota", total: 1, reasons: { quota: 1 } }),
		).toEqual(["You reached today's scan limit. Try again tomorrow."]);
	});

	it("names a run that stopped partway, with both ways forward", () => {
		expect(reasonOf({ failure: "transient" })).toEqual([
			"Couldn't finish reading this email. Try once more, or forward it again.",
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

	it("says what became of the email", () => {
		const row = (overrides: Partial<FailedInboundEmail>) =>
			mapInboundEmailToFailedRow(failedEmail(overrides));
		expect(row({})).toMatchObject({ label: "Nothing on it", isLost: true });
		expect(row({ failure: "quota" })).toMatchObject({
			label: "Not scanned",
			isLost: true,
		});
		expect(row({ failure: "partial", scanned: 1 })).toMatchObject({
			label: "Partly read",
			isLost: false,
		});
		// A Retry that couldn't list the email leaves it failed, but the
		// reviews an earlier run made still exist.
		expect(row({ failure: "transient", total: 3, scanned: 1 })).toMatchObject({
			label: "Partly read",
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
			mapInboundEmailToScanningRow({ ...scanning, total: 12, waiting: 7 }, NOW),
		).toEqual({
			id: "email-1",
			from: "shop@example.com",
			day: "29 Sept",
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
