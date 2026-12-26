import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { ReceiptEditForm } from "./receipt-edit-form";

const raspberries: ExtractedReceiptItem = {
	rawName: "FRAMBOESA",
	category: "PRODUCE",
	subcategory: "Fresh Fruit",
	productType: "Raspberries",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: 249,
	grossPriceCents: 249,
	discountCents: 0,
	totalPriceCents: 249,
	taxClass: "B",
	taxRatePercent: 6,
	pantryRelevant: true,
};

/** Each item row of the saved-receipt editor, as it is first drawn. */
function itemRows(
	items: ExtractedReceiptItem[],
	matchedItems: number[] = [],
): string[] {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => (
				<ReceiptEditForm
					extracted={{
						store: { name: "MERCADO", address: null },
						receipt: {
							transactionDate: "2026-12-20T12:00:00.000Z",
							totalPaidCents: 249 * items.length,
							currency: "EUR",
							items,
						},
					}}
					previewUrl={null}
					filename={null}
					matchedItems={matchedItems}
					knownProductTypes={{}}
					sameItems={{}}
					receiptId="r1"
					viewHref="/receipts/1"
					serverError={null}
				/>
			),
		},
	]);
	return renderToStaticMarkup(<Stub />)
		.split("<li")
		.slice(1)
		.filter((row) => row.includes('aria-controls="item-'));
}

const isOpen = (row: string) => row.includes('aria-expanded="true"');
const fieldsHidden = (row: string) =>
	/<div id="item-\d+-fields" hidden=""/.test(row);

describe("ReceiptEditForm", () => {
	it("starts with every item folded under its name and price", () => {
		const rows = itemRows([
			raspberries,
			{ ...raspberries, rawName: "PEPINO", productType: "Cucumber" },
		]);
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(isOpen(row)).toBe(false);
			expect(fieldsHidden(row)).toBe(true);
			expect(row).toContain("€2.49");
		}
		const title = rows[1].slice(0, rows[1].indexOf("</button>"));
		expect(title).toContain("Cucumber");
		expect(title).toContain("PEPINO");
	});

	it("opens only the item that has to be fixed before saving", () => {
		const [fine, unfinished] = itemRows([
			raspberries,
			{ ...raspberries, subcategory: "" },
		]);
		expect(isOpen(fine)).toBe(false);
		expect(isOpen(unfinished)).toBe(true);
		expect(fieldsHidden(unfinished)).toBe(false);
	});

	it("marks the items a search found, still folded", () => {
		const [other, found] = itemRows([raspberries, raspberries], [1]);
		expect(other).not.toContain("data-search-match");
		expect(found).toContain("data-search-match");
		expect(found).toContain("Matches your search.");
		expect(isOpen(found)).toBe(false);
	});
});
