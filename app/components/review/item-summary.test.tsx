import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemSummary } from "./item-summary";
import { ReceiptSummary } from "./receipt-summary";
import { TotalsSums } from "./review-totals-footer";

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
				priceDetails={["×2"]}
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

	it("shows a discount under the price, above the quantity", () => {
		const html = renderToStaticMarkup(
			<ItemSummary
				title="Yoghurt"
				priceText="Free"
				discountText="€1.20 off"
				priceDetails={["×2"]}
				categoryPath=""
			/>,
		);
		expect(html.indexOf("Free")).toBeLessThan(html.indexOf("€1.20 off"));
		expect(html.indexOf("€1.20 off")).toBeLessThan(html.indexOf("×2"));
	});
});

describe("ReceiptSummary", () => {
	const props = {
		storeName: "PINGO DOCE",
		address: "Rua Augusta 120, Lisboa",
		transactionDate: "2026-10-18T10:42:00",
		totalText: "€21.87",
		currency: "EUR",
		dateStatus: "ok" as const,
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

	it("marks a date that can't be saved in error ink with a badge", () => {
		const html = renderToStaticMarkup(
			<ReceiptSummary
				{...props}
				transactionDate="3016-08-30T12:00:00.000Z"
				dateStatus="error"
				totalsStatus={{ kind: "match" }}
			/>,
		);
		expect(html).toContain('class="text-error">30 Aug 3016</span>');
		expect(html).toContain("Can&#x27;t be saved");
		expect(html).not.toContain("Check the date");
	});

	it("marks a date that only looks wrong in warning ink with a badge", () => {
		const html = renderToStaticMarkup(
			<ReceiptSummary
				{...props}
				dateStatus="warning"
				totalsStatus={{ kind: "match" }}
			/>,
		);
		expect(html).toContain('class="text-warning">18 Oct 2026</span>');
		expect(html).toContain("Check the date");
		expect(html).not.toContain("be saved");
	});

	it("prints an ordinary date in plain ink with no badge", () => {
		const html = renderToStaticMarkup(
			<ReceiptSummary {...props} totalsStatus={{ kind: "match" }} />,
		);
		expect(html).toContain("<span>18 Oct 2026</span>");
		expect(html).not.toContain("Check the date");
		expect(html).not.toContain("be saved");
	});
});

describe("TotalsSums", () => {
	const text = (html: string) => html.replace(/<[^>]+>/g, "|");

	it("lists Items before discounts, then Discounts, Removed and Total paid", () => {
		const html = text(
			renderToStaticMarkup(
				<TotalsSums
					linesTotalCents={680}
					discountCents={120}
					depositCents={0}
					excludedCents={50}
					totalPaidCents={730}
					currency="EUR"
					status={{ kind: "match" }}
				/>,
			),
		);
		const order = ["Items", "€8.00", "Discounts", "−€1.20", "Removed by you"];
		const positions = order.map((label) => html.indexOf(label));
		expect(positions.every((p) => p >= 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);
		expect(html.indexOf("Total paid")).toBeGreaterThan(positions[4]);
	});

	it("draws no Discounts row when nothing was taken off", () => {
		const html = renderToStaticMarkup(
			<TotalsSums
				linesTotalCents={680}
				discountCents={0}
				depositCents={0}
				excludedCents={0}
				totalPaidCents={680}
				currency="EUR"
				status={{ kind: "match" }}
			/>,
		);
		expect(html).toContain("€6.80");
		expect(html).not.toContain("Discounts");
	});

	it("signs the Deposits row and places it after Discounts", () => {
		const charged = text(
			renderToStaticMarkup(
				<TotalsSums
					linesTotalCents={680}
					discountCents={120}
					depositCents={30}
					excludedCents={0}
					totalPaidCents={710}
					currency="EUR"
					status={{ kind: "match" }}
				/>,
			),
		);
		expect(charged.indexOf("Deposits")).toBeGreaterThan(
			charged.indexOf("Discounts"),
		);
		expect(charged).toContain("+€0.30");

		const returned = renderToStaticMarkup(
			<TotalsSums
				linesTotalCents={680}
				discountCents={0}
				depositCents={-10}
				excludedCents={0}
				totalPaidCents={670}
				currency="EUR"
				status={{ kind: "match" }}
			/>,
		);
		expect(returned).toContain("−€0.10");
	});

	it("draws no Deposits row without a deposit", () => {
		const html = renderToStaticMarkup(
			<TotalsSums
				linesTotalCents={680}
				discountCents={0}
				depositCents={0}
				excludedCents={0}
				totalPaidCents={680}
				currency="EUR"
				status={{ kind: "match" }}
			/>,
		);
		expect(html).not.toContain("Deposits");
	});
});
