import { describe, expect, it } from "vitest";
import {
	DEFAULT_RECEIPT_KIND,
	describeNonPantryReceipt,
	isReceiptKind,
	RECEIPT_KIND_DEFINITIONS,
	RECEIPT_KIND_LABELS,
	RECEIPT_KINDS,
	toReceiptKind,
} from "~/lib/receipt-relevance";

describe("receipt kinds", () => {
	it("keeps the gold set's vocabulary", () => {
		// These seven are the labels `bench/`'s gold receipts are annotated
		// with. Pass 2 answers in the same words so that scoring this pass
		// later needs no translation table — a change here silently makes
		// every existing gold label unscoreable.
		for (const kind of [
			"grocery",
			"food-service",
			"transport",
			"department-store",
			"personal-care",
			"confectionery",
			"variety",
		]) {
			expect(RECEIPT_KINDS).toContain(kind);
		}
	});

	it("has a label and a definition for every kind", () => {
		for (const kind of RECEIPT_KINDS) {
			expect(RECEIPT_KIND_LABELS[kind]).toBeTruthy();
			expect(RECEIPT_KIND_DEFINITIONS[kind]).toBeTruthy();
		}
	});

	it("recognises its own kinds and nothing else", () => {
		expect(isReceiptKind("grocery")).toBe(true);
		// The strings the ungrounded extraction field actually returned.
		expect(isReceiptKind("Fatura Simplificada")).toBe(false);
		expect(isReceiptKind("grocery receipt")).toBe(false);
		expect(isReceiptKind(undefined)).toBe(false);
	});
});

describe("toReceiptKind", () => {
	it("passes a known kind through", () => {
		expect(toReceiptKind("food-service")).toBe("food-service");
	});

	it("falls back for a draft written before relevance existed", () => {
		// A stored draft holds no kind at all, and the fallback has to be the
		// behaviour that receipt already had — counted, not quietly excluded.
		expect(toReceiptKind(undefined)).toBe(DEFAULT_RECEIPT_KIND);
		expect(DEFAULT_RECEIPT_KIND).toBe("grocery");
	});

	it("falls back for the phrases the extraction pass used to invent", () => {
		expect(toReceiptKind("FATURA SIMPLIFICADA")).toBe(DEFAULT_RECEIPT_KIND);
	});
});

describe("describeNonPantryReceipt", () => {
	it("names the kind it thinks this is", () => {
		expect(describeNonPantryReceipt("food-service")).toContain(
			"restaurant or café",
		);
	});

	it("stays vague when the kind says nothing useful", () => {
		// "This looks like a something else receipt" is worse than saying
		// nothing about the kind at all.
		expect(describeNonPantryReceipt("other")).toBe(
			"This does not look like a grocery receipt.",
		);
		expect(describeNonPantryReceipt("grocery")).toBe(
			"This does not look like a grocery receipt.",
		);
	});
});
