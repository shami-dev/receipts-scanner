import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewItemRow } from "~/components/review/review-item-row";
import type { ExtractedReceiptItem } from "~/lib/openai.server";
import { isAddedName, type ProductChoice } from "~/lib/product-search";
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
		added = [],
		movesProduct,
		elsewhere,
	}: {
		handAdded?: boolean;
		added?: ProductChoice[];
		movesProduct?: boolean;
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
			added={added}
			movesProduct={movesProduct}
			onFieldChange={noop}
			onProductPick={noop}
			onPlaceChange={noop}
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

	it("can be closed from its foot as well as its summary", () => {
		const fields = rowOf(line).split('id="item-0-fields"')[1];
		expect(fields).toMatch(/Remove item<\/button>.*<button[^>]*>Close item</);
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

	describe("Product", () => {
		const garlic: ExtractedReceiptItem = {
			...line,
			rawName: "ALHO NEGRO 100G",
			category: "PRODUCE",
			subcategory: "Fresh Vegetables",
			productType: "Black garlic",
		};
		const unlisted: ExtractedReceiptItem = {
			...garlic,
			scanPick: {
				productId: null,
				choices: ["garlic"],
				suggested: { name: "Black garlic" },
			},
		};
		const bananas: ExtractedReceiptItem = {
			...garlic,
			rawName: "BANANA IMPORTADA",
			subcategory: "Fresh Fruit",
			productType: "Bananas",
		};

		it("is one field, with where it lives in the summary", () => {
			const html = rowOf(bananas);
			expect(inputValue(html, "item-0-product")).toBe("Bananas");
			expect(html).toContain("Fruit &amp; Vegetables → Fresh Fruit");
			expect(html).not.toContain("item-0-category");
			expect(html).not.toContain("Which one is it?");
		});

		it("has a category to choose only when it isn't on the list", () => {
			expect(isAddedName("Black garlic")).toBe(true);
			const html = rowOf(garlic);
			expect(html).toContain('selected="">Fresh Vegetables</option>');
			expect(html).not.toContain("on all your receipts");
			// Said while the row is folded as well, as Save doesn't wait for it.
			const moves = "This moves Black garlic on all your receipts";
			const moving = rowOf(garlic, { movesProduct: true });
			expect(moving).toContain('aria-expanded="false"');
			expect(moving.split(moves)).toHaveLength(3);
		});

		it("offers a retired category to the item that is in it, and to no other", () => {
			const nori = {
				...garlic,
				category: "PANTRY",
				subcategory: "World Foods",
			} as const;
			expect(rowOf(nori)).toContain('selected="">World Foods</option>');
			expect(rowOf({ ...nori, subcategory: "Cans & Jars" })).not.toContain(
				"World Foods",
			);
		});

		it("asks which one it is, still folded, when the scan wasn't sure", () => {
			const unsure = {
				...bananas,
				scanPick: { productId: "bananas", choices: ["bananas", "plantains"] },
			};
			const html = rowOf(unsure);
			expect(html).toContain("Which one is it?");
			expect(html).toContain('aria-expanded="false"');
			expect(html).toMatch(/aria-pressed="true"[^>]*>.*?Bananas</);
			expect(html).toMatch(/aria-pressed="false"[^>]*>Plantains</);
			// An answer can still be changed.
			const answered = {
				...unsure,
				scanPick: { ...unsure.scanPick, answered: true as const },
			};
			expect(rowOf(answered)).toContain("Which one is it?");
		});

		it("opens an item that isn't on the list, with the name to add", () => {
			const html = rowOf(unlisted);
			expect(html).toContain('aria-expanded="true"');
			expect(html).toContain("Not on the list yet");
			expect(html).toContain("Add “Black garlic”");
			expect(inputValue(html, "item-0-product")).toBe("");
			expect(html).not.toContain("item-0-category");
		});

		it("doesn't offer to add what the account has added", () => {
			const added = [
				{
					name: "Black garlic",
					category: "PRODUCE",
					subcategory: "Fresh Vegetables",
				} as const,
			];
			const html = rowOf(unlisted, { added });
			expect(html).not.toContain("Add “Black garlic”");
			expect(html).toMatch(/aria-pressed="false"[^>]*>Black garlic</);
		});

		it("is asked for when the printed name is a product from somewhere else", () => {
			const moved = {
				...bananas,
				rawName: "BANANAS",
				productType: "",
				subcategory: "Cut Fruit & Vegetables",
			};
			expect(rowOf(moved)).toContain("Needs a product");
			expect(rowOf({ ...moved, subcategory: "Fresh Fruit" })).not.toContain(
				"Needs a product",
			);
		});

		it("is the first thing to fill in on a hand-added item", () => {
			const html = rowOf(bananas, { handAdded: true });
			expect(inputValue(html, "item-0-product")).toBe("");
			expect(html).toContain("Needs a product and a price");
			expect(html).not.toContain("item-0-rawName");
		});
	});
});
