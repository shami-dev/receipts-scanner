import { describe, expect, it } from "vitest";
import type { CanonicalReceipt } from "../schema";
import { scoreReceipt } from "../score";
import { simpleReceipt } from "../score/fixtures";
import {
	amountToCents,
	DOC_PARSER_NOT_ATTEMPTED,
	UNKNOWN_TEXT,
} from "./doc-parser";

describe("amountToCents", () => {
	it("converts a float amount to integer cents", () => {
		expect(amountToCents(1.29)).toBe(129);
		expect(amountToCents(4.5)).toBe(450);
		expect(amountToCents(0)).toBe(0);
	});

	it("rounds half away from zero rather than trusting binary floats", () => {
		expect(amountToCents(0.005)).toBe(1);
		expect(amountToCents(1.005)).toBe(101);
		expect(amountToCents(-0.005)).toBe(-1);
	});
});

/**
 * The property that makes a lossy adapter comparable at all: the filler a
 * mapper is forced to put in a required canonical field must never reach the
 * accuracy denominator — neither as a wrong answer nor, worse, as a right one.
 */
describe("doc-parser sentinels under scoring", () => {
	const gold = simpleReceipt();

	/** What a doc parser's mapper produces: right names and prices, filler everywhere else. */
	function docParserPrediction(): CanonicalReceipt {
		return {
			...gold,
			items: gold.items.map((item) => ({
				rawName: item.rawName,
				quantity: item.quantity,
				unit: item.unit,
				unitPriceCents: item.unitPriceCents,
				grossPriceCents: item.totalPriceCents,
				discountCents: 0,
				totalPriceCents: item.totalPriceCents,
				taxClass: UNKNOWN_TEXT,
				taxRatePercent: 0,
			})),
		};
	}

	const score = scoreReceipt(
		{ id: "r1", strata: ["short"], truth: gold },
		{ receipt: docParserPrediction() },
		{
			discountConvention: "net-only",
			notAttempted: DOC_PARSER_NOT_ATTEMPTED,
		},
	);

	it("scores the sentinel fields not-attempted, never correct or wrong", () => {
		for (const field of ["taxClass", "taxRatePercent"] as const) {
			expect(score.lineFields[field].notAttempted).toBe(score.matchedLineCount);
			expect(score.lineFields[field].correct).toBe(0);
			expect(score.lineFields[field].wrong).toBe(0);
		}
	});

	it("still scores the fields the parser really does report", () => {
		expect(score.lineFields.rawName.correct).toBe(score.matchedLineCount);
		expect(score.lineFields.netTotalCents.correct).toBe(score.matchedLineCount);
	});

	it("carries the not-attempted set into the score, so the report can say what was skipped", () => {
		expect(score.notAttempted).toContain("taxClass");
		expect(score.notAttempted).toContain("grossPriceCents");
		expect(score.notAttempted).toContain("discountCents");
	});
});
