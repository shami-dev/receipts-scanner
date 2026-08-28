import { describe, expect, it } from "vitest";
import type { CanonicalLine } from "../schema";
import {
	type CompareOptions,
	compareLine,
	compareReceiptFields,
	netTotalCents,
	notAttemptedFields,
} from "./fields";
import { discountedReceipt, simpleReceipt } from "./fixtures";
import { toNetOnly } from "./mutate";

const GROSS: CompareOptions = { discountConvention: "gross-and-discount" };
const NET: CompareOptions = { discountConvention: "net-only" };

function goldLine(overrides: Partial<CanonicalLine> = {}): CanonicalLine {
	return { ...(discountedReceipt().items[0] as CanonicalLine), ...overrides };
}

describe("netTotalCents", () => {
	it("derives the same net from either convention", () => {
		const gold = discountedReceipt().items[0] as CanonicalLine;
		const netOnly = toNetOnly(discountedReceipt()).items[0] as CanonicalLine;
		expect(netTotalCents(gold, "gross-and-discount")).toBe(250);
		expect(netTotalCents(netOnly, "net-only")).toBe(250);
	});
});

describe("compareLine", () => {
	it("scores an identical line entirely correct", () => {
		const line = goldLine();
		const verdicts = compareLine(line, line, GROSS);
		expect(verdicts.rawName).toBe("correct");
		expect(verdicts.netTotalCents).toBe("correct");
		expect(verdicts.grossPriceCents).toBe("correct");
		expect(verdicts.discountCents).toBe("correct");
		expect(verdicts.ean).toBe("correct");
	});

	it("accepts a render-truncated name", () => {
		const gold = goldLine({ rawName: "PRODUTO ALFA ORIGINAL" });
		const predicted = goldLine({ rawName: "PRODUTO ALFA ORIG" });
		expect(compareLine(gold, predicted, GROSS).rawName).toBe("correct");
	});

	it("accepts the text-layer reading where a page and its text layer disagree", () => {
		const gold = goldLine({
			rawName: "PRODUTO ALFA ORIG",
			rawNameFromTextLayer: "PRODUTO ALFA ORIGINAL COMPLETO",
		});
		const predicted = goldLine({ rawName: "PRODUTO ALFA ORIGINAL COMPLETO" });
		expect(compareLine(gold, predicted, GROSS).rawName).toBe("correct");
	});

	it("counts agreement that the receipt prints no quantity as correct", () => {
		const gold = goldLine({ quantity: null, unitPriceCents: null });
		const predicted = goldLine({ quantity: null, unitPriceCents: null });
		const verdicts = compareLine(gold, predicted, GROSS);
		expect(verdicts.quantity).toBe("correct");
		expect(verdicts.unitPriceCents).toBe("correct");
	});

	it("separates a dropped value from an invented one", () => {
		const gold = goldLine({ quantity: 2 });
		expect(
			compareLine(gold, goldLine({ quantity: null }), GROSS).quantity,
		).toBe("missing");
		expect(
			compareLine(goldLine({ quantity: null }), gold, GROSS).quantity,
		).toBe("fabricated");
	});

	it("does not score gross or discount for a net-only adapter", () => {
		const gold = goldLine();
		const predicted = toNetOnly(discountedReceipt()).items[0] as CanonicalLine;
		const verdicts = compareLine(gold, predicted, NET);
		expect(verdicts.grossPriceCents).toBe("not-attempted");
		expect(verdicts.discountCents).toBe("not-attempted");
		expect(verdicts.netTotalCents).toBe("correct");
	});

	it("flags the same net-only line as wrong when scored under the other convention", () => {
		const gold = goldLine();
		const predicted = toNetOnly(discountedReceipt()).items[0] as CanonicalLine;
		const verdicts = compareLine(gold, predicted, GROSS);
		expect(verdicts.grossPriceCents).toBe("wrong");
		expect(verdicts.discountCents).toBe("wrong");
	});

	it("reads a parenthesised tax marker as the same class", () => {
		const gold = goldLine({ taxClass: "A" });
		const predicted = goldLine({ taxClass: "(A)" });
		expect(compareLine(gold, predicted, GROSS).taxClass).toBe("correct");
	});

	it("keeps an absent optional field out of the denominator", () => {
		const gold = goldLine({ ean: undefined, storeSection: undefined });
		const verdicts = compareLine(gold, gold, GROSS);
		expect(verdicts.ean).toBe("not-applicable");
		expect(verdicts.storeSection).toBe("not-applicable");
		expect(verdicts.lineKind).toBe("not-applicable");
	});

	it("treats an implicit and an explicit `product` line kind as the same thing", () => {
		const gold = goldLine({ lineKind: undefined });
		const predicted = goldLine({ lineKind: "product" });
		expect(compareLine(gold, predicted, GROSS).lineKind).toBe("not-applicable");
	});

	it("honours an adapter's declared unscorable fields", () => {
		const gold = goldLine();
		const options: CompareOptions = {
			discountConvention: "gross-and-discount",
			notAttempted: ["taxClass", "taxRatePercent"],
		};
		const verdicts = compareLine(gold, goldLine({ taxClass: "Z" }), options);
		expect(verdicts.taxClass).toBe("not-attempted");
		expect(verdicts.taxRatePercent).toBe("not-attempted");
	});
});

describe("compareReceiptFields", () => {
	it("scores an identical receipt correct and ignores absent optionals", () => {
		const receipt = simpleReceipt();
		const verdicts = compareReceiptFields(receipt, receipt, GROSS);
		expect(verdicts.storeName).toBe("correct");
		expect(verdicts.transactionDate).toBe("correct");
		expect(verdicts.totalPaidCents).toBe("correct");
		expect(verdicts.totalSavingsCents).toBe("not-applicable");
	});

	it("ignores case and spacing in the store name and currency", () => {
		const gold = simpleReceipt();
		const predicted = {
			...gold,
			store: { ...gold.store, name: "  LOJA   SINTETICA " },
			currency: "eur",
		};
		const verdicts = compareReceiptFields(gold, predicted, GROSS);
		expect(verdicts.storeName).toBe("correct");
		expect(verdicts.currency).toBe("correct");
	});

	it("requires the timestamp to match exactly", () => {
		const gold = simpleReceipt();
		const predicted = { ...gold, transactionDate: "2026-03-04T17:46:00" };
		expect(compareReceiptFields(gold, predicted, GROSS).transactionDate).toBe(
			"wrong",
		);
	});

	it("compares the date half only for an adapter with no time field", () => {
		// A doc parser that returns `INVOICE_RECEIPT_DATE` and nothing else is
		// not wrong about a time it never claimed to read.
		const gold = simpleReceipt();
		const predicted = { ...gold, transactionDate: "2026-03-04T00:00:00" };
		const options: CompareOptions = { ...GROSS, dateGranularity: "day" };
		expect(compareReceiptFields(gold, predicted, options).transactionDate).toBe(
			"correct",
		);
	});

	describe("transactionDay", () => {
		it("forgives a missing clock time that `transactionDate` calls wrong", () => {
			// The finding this column exists to make standing: at `second` a
			// vision model that read the right day and no time is simply wrong,
			// and the two verdicts together say which of the two happened.
			const gold = simpleReceipt();
			const predicted = { ...gold, transactionDate: "2026-03-04T00:00:00" };
			const verdicts = compareReceiptFields(gold, predicted, GROSS);
			expect(verdicts.transactionDate).toBe("wrong");
			expect(verdicts.transactionDay).toBe("correct");
		});

		it("is wrong when the day itself is wrong, time or no time", () => {
			const gold = simpleReceipt();
			const verdicts = compareReceiptFields(
				gold,
				{ ...gold, transactionDate: "2026-03-05T14:12:00" },
				GROSS,
			);
			expect(verdicts.transactionDay).toBe("wrong");
		});

		it("ignores the adapter's declared granularity", () => {
			// `dateGranularity` is what `transactionDate` is scored at. This
			// column asks every config the same question regardless, so a
			// `"day"` adapter's two verdicts agree rather than diverging.
			const gold = simpleReceipt();
			const predicted = { ...gold, transactionDate: "2026-03-04T00:00:00" };
			const options: CompareOptions = { ...GROSS, dateGranularity: "day" };
			const verdicts = compareReceiptFields(gold, predicted, options);
			expect(verdicts.transactionDate).toBe("correct");
			expect(verdicts.transactionDay).toBe("correct");
		});

		it("follows `transactionDate` into not-attempted without being declared", () => {
			const gold = simpleReceipt();
			const options: CompareOptions = {
				...GROSS,
				notAttempted: ["transactionDate"],
			};
			const verdicts = compareReceiptFields(gold, gold, options);
			expect(verdicts.transactionDate).toBe("not-attempted");
			expect(verdicts.transactionDay).toBe("not-attempted");
			expect(notAttemptedFields(options)).toContain("transactionDay");
		});
	});

	it("still catches a wrong date at day granularity", () => {
		const gold = simpleReceipt();
		const predicted = { ...gold, transactionDate: "2026-03-05T00:00:00" };
		const options: CompareOptions = { ...GROSS, dateGranularity: "day" };
		expect(compareReceiptFields(gold, predicted, options).transactionDate).toBe(
			"wrong",
		);
	});
});

describe("notAttemptedFields", () => {
	it("always includes gross and discount for a net-only adapter", () => {
		expect(notAttemptedFields(NET)).toEqual([
			"discountCents",
			"grossPriceCents",
		]);
	});

	it("merges a declared list with the convention's implied fields", () => {
		expect(
			notAttemptedFields({
				discountConvention: "net-only",
				notAttempted: ["ean"],
			}),
		).toEqual(["discountCents", "ean", "grossPriceCents"]);
	});
});
