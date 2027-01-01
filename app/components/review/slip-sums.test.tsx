import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SlipSums } from "~/components/review/slip-sums";
import { createReceiptDraft } from "~/lib/receipt-draft";
import { reconcileDraft } from "~/lib/review-reconciliation";

function textOf(totalPaidCents: number, depositCents = 0): string {
	const draft = createReceiptDraft({
		store: { name: "Larkmoor Market", address: null },
		receipt: {
			transactionDate: "2026-12-20",
			totalPaidCents,
			depositCents,
			currency: "EUR",
			items: [
				{
					rawName: "KEFIR 500ML",
					category: "DAIRY",
					subcategory: "Yogurt",
					productType: "Kefir",
					quantity: 1,
					unit: "pieces",
					unitPriceCents: 179,
					grossPriceCents: 179,
					discountCents: 0,
					totalPriceCents: 179,
					taxClass: "A",
					taxRatePercent: 6,
					pantryRelevant: true,
				},
			],
		},
	});
	return renderToStaticMarkup(
		<SlipSums draft={draft} sums={reconcileDraft(draft)} />,
	).replace(/<[^>]+>/g, "|");
}

describe("SlipSums", () => {
	it("has one sum where the items come to the total", () => {
		const text = textOf(179);
		expect(text).toContain("Total paid|, 1 item");
		expect(text.match(/1\.79/g)).toHaveLength(1);
	});

	it("shows what makes the total up, and a gap", () => {
		const withDeposit = textOf(189, 10);
		expect(withDeposit).toContain("Bottle deposits");
		expect(withDeposit).toContain("1.79");
		expect(textOf(679)).toContain("1.79");
	});
});
