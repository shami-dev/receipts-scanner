import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewItemRow } from "~/components/review/review-item-row";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { addItem, createReceiptDraft } from "~/lib/receipt-draft";

const noop = () => undefined;

const line: ExtractedReceiptItem = {
	rawName: "CLARA LÍQUIDA 300 ML",
	category: "DAIRY",
	subcategory: "Eggs",
	productType: "Liquid Egg Whites",
	quantity: 1,
	unit: "pieces",
	unitPriceCents: null,
	grossPriceCents: 240,
	discountCents: 0,
	totalPriceCents: 240,
	taxClass: "A",
	taxRatePercent: 6,
	pantryRelevant: true,
};

/** Server-rendered markup of one row: the last one of a receipt holding `item`. */
function rowOf(
	item: ExtractedReceiptItem,
	{
		handAdded = false,
		known = {},
		elsewhere,
	}: {
		handAdded?: boolean;
		known?: Record<string, string[]>;
		elsewhere?: { receiptCount: number; change: boolean };
	} = {},
): string {
	const scanned = createReceiptDraft({
		store: { name: "MERCADO", address: null },
		receipt: {
			transactionDate: "2026-12-20T12:00:00.000Z",
			totalPaidCents: 240,
			currency: "EUR",
			items: [item],
		},
	});
	const draft = handAdded ? addItem(scanned) : scanned;
	return renderToStaticMarkup(
		<ReviewItemRow
			entry={draft.items[draft.items.length - 1]}
			index={0}
			canRemove
			knownProductTypes={known}
			onFieldChange={noop}
			onQuantityChange={noop}
			onQuantityBlur={noop}
			onPackSizeChange={noop}
			onPackSizeBlur={noop}
			onPriceChange={noop}
			onPriceBlur={noop}
			onRemove={noop}
			onRemoveDiscount={noop}
			elsewhere={elsewhere && { ...elsewhere, onChange: noop }}
		/>,
	);
}

/** The value an input is drawn with, or `undefined` when it isn't there. */
function inputValue(html: string, id: string): string | undefined {
	const input = html.match(new RegExp(`<input[^>]* id="${id}"[^>]*>`))?.[0];
	return input?.match(/ value="([^"]*)"/)?.[1];
}

describe("ReviewItemRow", () => {
	it("offers the same change on other receipts only when there are some", () => {
		expect(rowOf(line)).not.toContain("Also change it in");
		const offered = rowOf(line, {
			elsewhere: { receiptCount: 1, change: false },
		});
		expect(offered).toMatch(/Also change it in(?: |<!-- -->)+1 other receipt</);
		expect(offered).not.toMatch(/<input[^>]*elsewhere[^>]*checked/);
		expect(
			rowOf(line, { elsewhere: { receiptCount: 3, change: true } }),
		).toMatch(/<input[^>]*elsewhere[^>]*checked/);
	});

	it("shows the size in the name beside the quantity, not in its place", () => {
		const html = rowOf(line);
		expect(inputValue(html, "item-0-quantity")).toBe("1");
		expect(inputValue(html, "item-0-size")).toBe("300 ml");
		expect(html).toContain("€8.00 per l");
		expect(inputValue(html, "item-0-unitPrice")).toBe("2.40");
	});

	it("leaves the size blank when the name gives none", () => {
		const html = rowOf({ ...line, rawName: "QUEIJO COTTAGE" });
		expect(inputValue(html, "item-0-size")).toBe("");
		expect(html).not.toContain("size-note");
	});

	it("says when the size is the one typed last time", () => {
		const cottage = {
			...line,
			rawName: "QUEIJO COTTAGE",
			knownPackSize: {
				size: "200 g",
				lastTime: { productKey: "QUEIJO COTTAGE", chainKey: "LIDL" },
			},
		};
		const html = rowOf(cottage);
		expect(inputValue(html, "item-0-size")).toBe("200 g");
		expect(html).toContain("€12.00 per kg · Same size as last time");
		expect(rowOf({ ...cottage, packSize: "250 g" })).not.toContain("last time");
		// A saved item's own size came from nowhere else.
		const own = rowOf({ ...cottage, knownPackSize: { size: "200 g" } });
		expect(inputValue(own, "item-0-size")).toBe("200 g");
		expect(own).not.toContain("last time");
	});

	it("offers a size on a hand-added item", () => {
		const html = rowOf(line, { handAdded: true });
		// Unfinished, so it opens itself; a scanned item starts folded.
		expect(html).toContain('aria-expanded="true"');
		expect(rowOf(line)).toContain('aria-expanded="false"');
		expect(inputValue(html, "item-0-size")).toBe("");
		expect(inputValue(html, "item-0-totalPrice")).toBe("");
		expect(inputValue(html, "item-0-unitPrice")).toBeUndefined();
	});

	it("shows a weight as the size of one, beside its price per kg", () => {
		const bananas: ExtractedReceiptItem = {
			...line,
			rawName: "BANANA",
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
			unit: "kg",
			quantity: 0.514,
			unitPriceCents: 299,
			grossPriceCents: 154,
			totalPriceCents: 154,
		};
		const html = rowOf(bananas);
		expect(inputValue(html, "item-0-quantity")).toBe("1");
		expect(inputValue(html, "item-0-size")).toBe("0.514 kg");
		expect(inputValue(html, "item-0-unitPrice")).toBe("2.99");
		expect(html).toContain("Price per kg");
		expect(html).not.toContain("Unit price");
		expect(html).not.toContain("size-note");

		const noWeight = rowOf({
			...bananas,
			quantity: null,
			unitPriceCents: null,
		});
		expect(inputValue(noWeight, "item-0-quantity")).toBe("1");
		expect(inputValue(noWeight, "item-0-size")).toBe("");
		expect(inputValue(noWeight, "item-0-unitPrice")).toBe("1.54");
		expect(noWeight).toContain("Unit price");
	});

	it("asks for no size on an item that isn't food", () => {
		const html = rowOf({ ...line, category: "OTHER", subcategory: "Not Food" });
		expect(inputValue(html, "item-0-size")).toBeUndefined();
		expect(inputValue(html, "item-0-unitPrice")).toBeDefined();
		expect(inputValue(html, "item-0-totalPrice")).toBe("2.40");
	});

	it("points at a size that makes the price absurd, with the likely one", () => {
		const html = rowOf({ ...line, packSize: "300 l" });
		expect(html).toContain("Only €0.01 per l");
		expect(html).toContain("Use 300 ml");
		expect(html).not.toContain('aria-invalid="true"');
	});

	it("says what a size it can't read should look like", () => {
		const html = rowOf({ ...line, packSize: "a tub" });
		expect(inputValue(html, "item-0-size")).toBe("a tub");
		expect(html).toContain(
			"Use a weight, volume or count, like 500 g or 12 pieces",
		);
		expect(html).toContain('aria-invalid="true"');
	});

	describe("Product type", () => {
		const banana: ExtractedReceiptItem = {
			...line,
			rawName: "BANANA IMPORTADA",
			category: "PRODUCE",
			subcategory: "Fresh Fruit",
			productType: "Banana",
		};
		const known = { "PRODUCE:fresh-fruit": ["Apples", "Bananas"] };

		it("says when a new name is close to a saved one", () => {
			const html = rowOf(banana, { known });
			expect(inputValue(html, "item-0-productType")).toBe("Banana");
			expect(html).toContain("New product type, close to Bananas");
			expect(html).toContain(
				'aria-label="Use Bananas as the product type of item 1"',
			);
			expect(html).toContain('aria-describedby="item-0-productType-note"');
			// Only a suggestion: the row stays ready to save.
			expect(html).not.toContain("bg-warning/5");
		});

		it("says nothing for a saved name, or a new one like no other", () => {
			for (const productType of ["bananas", "Red Apples", "Dragon Fruit"]) {
				const html = rowOf({ ...banana, productType }, { known });
				expect(html).not.toContain("New product type");
			}
		});

		it("compares with this item's subcategory only", () => {
			const elsewhere = { "SNACKS:nuts-dried-fruit": ["Bananas"] };
			const html = rowOf(banana, { known: elsewhere });
			expect(html).not.toContain("New product type");
		});

		it("checks the printed name when the field is blank, as Save uses it", () => {
			const blank = { ...banana, rawName: "BANANA", productType: "" };
			expect(rowOf(blank, { known })).toContain("close to Bananas");
			expect(rowOf(blank, { known })).toContain('placeholder="BANANA"');
		});

		it("stays quiet on a fresh hand-added item", () => {
			const html = rowOf(banana, { known, handAdded: true });
			expect(inputValue(html, "item-0-productType")).toBe("");
			expect(html).not.toContain("New product type");
		});
	});
});
