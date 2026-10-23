import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemSummary } from "./item-summary";
import { ReceiptSummary } from "./receipt-summary";

/**
 * Server-rendered markup only, as in `components/ui/toast.test.tsx`. The
 * review row and the read-only receipt page both draw these, so what each
 * line shows, and when, is pinned here once.
 */
describe("ItemSummary", () => {
	it("shows the printed name only when it differs from the title", () => {
		const differs = renderToStaticMarkup(
			<ItemSummary
				title="Banana"
				priceText="€1.56"
				printedName="BANANA IMPORT"
				categoryPath="Fruit & Vegetables → Fresh Fruit"
			/>,
		);
		const same = renderToStaticMarkup(
			<ItemSummary
				title="BANANA IMPORT"
				priceText="€1.56"
				printedName="BANANA IMPORT"
				categoryPath=""
			/>,
		);
		expect(differs).toContain("BANANA IMPORT");
		expect(differs).toContain("Fruit &amp; Vegetables → Fresh Fruit");
		expect(same.match(/BANANA IMPORT/g)).toHaveLength(1);
	});

	it("draws no empty lines for a missing detail, note or badges", () => {
		const bare = renderToStaticMarkup(
			<ItemSummary title="Apple" priceText="€3.20" categoryPath="" />,
		);
		const full = renderToStaticMarkup(
			<ItemSummary
				title="Apple"
				priceText="€3.20"
				priceDetail="×2"
				categoryPath=""
				note="Needs subcategory"
				badges={<span>Not food</span>}
			/>,
		);
		expect(bare.match(/<span/g)).toHaveLength(5);
		expect(full).toContain("×2");
		expect(full).toContain("Needs subcategory");
		expect(full).toContain("Not food");
	});
});

describe("ReceiptSummary", () => {
	const props = {
		storeName: "PINGO DOCE",
		address: "Rua Augusta 120, Lisboa",
		transactionDate: "2026-10-18T10:42:00",
		totalText: "€21.87",
		currency: "EUR",
	};

	it("keeps the address and the date on separate lines", () => {
		const html = renderToStaticMarkup(
			<ReceiptSummary {...props} totalsStatus={{ kind: "match" }} />,
		);
		expect(html).toContain("Rua Augusta 120, Lisboa</span>");
		expect(html).toContain(">18 Oct 2026</span>");
		expect(html).not.toContain("·");
		expect(html).toContain("Totals match");
	});

	it("drops the badge for a gap the reviewer marked correct", () => {
		const html = renderToStaticMarkup(
			<ReceiptSummary
				{...props}
				totalsStatus={{ kind: "dismissed", gapCents: 120 }}
			/>,
		);
		expect(html).not.toContain("marked correct");
	});
});
