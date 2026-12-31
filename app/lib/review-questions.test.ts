import { describe, expect, it } from "vitest";
import type {
	ExtractedReceipt,
	ExtractedReceiptItem,
} from "~/lib/openai.server";
import { createReceiptDraft, updateTotalPaidInput } from "~/lib/receipt-draft";
import {
	isRefused,
	type ReviewFacts,
	receiptQuestions,
	reviewState,
} from "~/lib/review-questions";

const TODAY = new Date();
const today = TODAY.toISOString().slice(0, 10);

const NOTHING_ELSE: ReviewFacts = {
	duplicate: null,
	dateSwap: null,
	isPurchase: true,
};

const item = (
	name: string,
	cents: number,
	overrides: Partial<ExtractedReceiptItem> = {},
): ExtractedReceiptItem => ({
	rawName: name.toUpperCase(),
	category: "DAIRY",
	subcategory: "Yogurt",
	productType: name,
	quantity: 1,
	unit: "pieces",
	unitPriceCents: cents,
	grossPriceCents: cents,
	discountCents: 0,
	totalPriceCents: cents,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
	...overrides,
});

const draftOf = (
	receipt: Partial<ExtractedReceipt["receipt"]> = {},
): ReturnType<typeof createReceiptDraft> =>
	createReceiptDraft({
		store: { name: "Larkmoor Market", address: null },
		receipt: {
			transactionDate: today,
			totalPaidCents: 300,
			currency: "EUR",
			items: [item("Kefir", 100), item("Skyr", 200)],
			...receipt,
		},
	});

const kinds = (...args: Parameters<typeof receiptQuestions>) =>
	receiptQuestions(...args).map(({ kind }) => kind);

describe("receiptQuestions", () => {
	it("asks nothing about a receipt that adds up", () => {
		expect(receiptQuestions(draftOf(), NOTHING_ELSE)).toEqual([]);
	});

	it("asks about everything at once, the likeliest reason to stop first", () => {
		const draft = draftOf({
			transactionDate: "2009-03-08",
			totalPaidCents: 999,
			items: [item("Candle", 100, { pantryRelevant: false })],
		});
		const twin = { id: "r1", transactionDate: TODAY };
		expect(
			kinds(draft, { ...NOTHING_ELSE, duplicate: twin, isPurchase: false }),
		).toEqual(["duplicate", "not-a-purchase", "no-food", "date", "total"]);
	});

	it("doesn't ask whether it's a receipt when the scan never said", () => {
		expect(
			kinds(draftOf(), { ...NOTHING_ELSE, isPurchase: undefined }),
		).toEqual([]);
	});

	it("doesn't ask again what was answered, until it is another question", () => {
		const draft = draftOf({ totalPaidCents: 450 });
		const [question] = receiptQuestions(draft, NOTHING_ELSE);
		const answered = new Set([question.key]);
		expect(kinds(draft, NOTHING_ELSE, answered)).toEqual([]);
		expect(
			kinds(updateTotalPaidInput(draft, "4.60"), NOTHING_ELSE, answered),
		).toEqual(["total"]);
	});

	it("says how much is missing, and which item is the one too much", () => {
		expect(
			receiptQuestions(draftOf({ totalPaidCents: 450 }), NOTHING_ELSE),
		).toMatchObject([{ gapCents: 150, suspectId: null }]);
		const tooMuch = draftOf({ totalPaidCents: 100 });
		expect(receiptQuestions(tooMuch, NOTHING_ELSE)).toMatchObject([
			{ gapCents: -200, suspectId: tooMuch.items[1].id },
		]);
		// Two cost that much, so neither is pointed at.
		expect(
			receiptQuestions(
				draftOf({
					totalPaidCents: 100,
					items: [item("Kefir", 100), item("Skyr", 100)],
				}),
				NOTHING_ELSE,
			),
		).toMatchObject([{ gapCents: -100, suspectId: null }]);
	});

	it("waits for a total before it compares one", () => {
		expect(kinds(updateTotalPaidInput(draftOf(), ""), NOTHING_ELSE)).toEqual(
			[],
		);
	});

	it("asks about a swapped date only while the form is on it", () => {
		const facts = {
			...NOTHING_ELSE,
			dateSwap: { read: "2009-03-08", suggested: today },
		};
		expect(receiptQuestions(draftOf(), facts)).toMatchObject([
			{ kind: "date-swapped", read: "2009-03-08" },
		]);
		// Not offered back when Save would turn it away.
		expect(
			receiptQuestions(draftOf(), {
				...facts,
				dateSwap: { read: "0309-03-08", suggested: today },
			}),
		).toMatchObject([{ kind: "date-swapped", read: null }]);
		const yesterday = new Date(TODAY.getTime() - 24 * 60 * 60 * 1000);
		expect(
			kinds(
				draftOf({ transactionDate: yesterday.toISOString().slice(0, 10) }),
				facts,
			),
		).toEqual([]);
	});

	it("can't be waved past a date no receipt has", () => {
		const draft = draftOf({ transactionDate: "0309-08-27" });
		const [question] = receiptQuestions(draft, NOTHING_ELSE);
		expect(isRefused(question)).toBe(true);
		expect(kinds(draft, NOTHING_ELSE, new Set([question.key]))).toEqual([
			"date",
		]);

		const [old] = receiptQuestions(
			draftOf({ transactionDate: "2012-08-27" }),
			NOTHING_ELSE,
		);
		expect(old.kind).toBe("date");
		expect(isRefused(old)).toBe(false);
	});
});

describe("reviewState", () => {
	it("is ready when there is nothing to check", () => {
		expect(reviewState(draftOf(), NOTHING_ELSE)).toEqual({
			toCheck: 0,
			questions: [],
			isReady: true,
		});
	});

	it("counts the receipt's questions and its unsure items together", () => {
		const draft = draftOf({
			totalPaidCents: 450,
			items: [
				item("Kefir", 100, {
					scanPick: { productId: null },
				}),
				item("Skyr", 200),
			],
		});
		expect(reviewState(draft, NOTHING_ELSE)).toMatchObject({
			toCheck: 2,
			isReady: false,
		});
	});

	it("isn't ready with something Save would turn away", () => {
		const draft = createReceiptDraft({
			store: { name: " ", address: null },
			receipt: {
				transactionDate: today,
				totalPaidCents: 100,
				currency: "EUR",
				items: [item("Kefir", 100)],
			},
		});
		expect(reviewState(draft, NOTHING_ELSE)).toMatchObject({
			toCheck: 0,
			isReady: false,
		});
	});
});
