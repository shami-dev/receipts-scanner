import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { ReceiptEditor } from "./receipt-editor";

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

/** The editor of a saved receipt, as it is first drawn. */
function drawn(items: ExtractedReceiptItem[], totalPaidCents: number): string {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => (
				<ReceiptEditor
					receiptId="r1"
					extracted={{
						store: { name: "MERCADO", address: null },
						receipt: {
							transactionDate: "2026-12-20T12:00:00.000Z",
							totalPaidCents,
							currency: "EUR",
							items,
						},
					}}
					storeName="Mercado"
					previewUrl={null}
					addedProducts={{}}
					sameItems={{}}
					viewHref="/receipts/r1"
					serverError={null}
				/>
			),
		},
	]);
	return renderToStaticMarkup(<Stub />);
}

describe("ReceiptEditor", () => {
	it("starts with every item closed, and nothing to save", () => {
		const html = drawn(
			[
				raspberries,
				{ ...raspberries, rawName: "PEPINO", productType: "Cucumber" },
			],
			498,
		);
		expect(html.match(/aria-controls="item-\d+-fields"/g)).toHaveLength(2);
		expect(html).not.toContain('aria-expanded="true"');
		expect(html).toContain("Cucumber");
		expect(html).toContain("PEPINO");
		expect(html).toMatch(/<button[^>]*disabled=""[^>]*>No changes yet</);
		expect(html).not.toContain("to check");
	});

	it("points at what doesn't add up, and not at what was settled before", () => {
		const notFood = { ...raspberries, pantryRelevant: false };
		expect(drawn([notFood], 300)).toContain("1 to check");
		// Saving one with no food on it was a choice already.
		expect(drawn([notFood], 249)).not.toContain("to check");
	});
});
