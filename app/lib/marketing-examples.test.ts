import { describe, expect, it } from "vitest";
import { formatCurrency, formatShareLabel } from "~/lib/format";
import {
	EXAMPLE_PRICES,
	EXAMPLE_SUBCATEGORY_ITEMS,
	EXAMPLE_SUBCATEGORY_ROWS,
} from "~/lib/marketing-examples";

/** The figures the marketing mockup (`docs/design/marketing.dc.html`) prints. */
describe("marketing examples", () => {
	it("ranks the subcategories with the mockup's amounts and shares", () => {
		expect(
			EXAMPLE_SUBCATEGORY_ROWS.map((row) => [
				row.name,
				formatCurrency(row.totalCents),
				formatShareLabel(row.sharePercent),
			]),
		).toEqual([
			["Fresh Poultry", "€42.30", "14%"],
			["Milk & Cream", "€38.20", "13%"],
			["Fresh Fruit", "€31.40", "10%"],
			["Bread & Rolls", "€22.10", "7%"],
			["Coffee & Tea", "€16.50", "5%"],
		]);
	});

	it("preloads every row, so the list never fetches", () => {
		for (const row of EXAMPLE_SUBCATEGORY_ROWS) {
			expect(EXAMPLE_SUBCATEGORY_ITEMS[row.id]).toBeDefined();
		}
	});

	it("builds the olive oil card the mockup draws", () => {
		expect(EXAMPLE_PRICES.cards).toHaveLength(1);
		const [card] = EXAMPLE_PRICES.cards;
		expect(card).toMatchObject({
			title: "Extra virgin olive oil",
			unitLabel: "per item",
			priceText: "€5.99",
			sentence: "Up 20% at PINGO DOCE since April, from €4.99.",
			change: { direction: "up", text: "20%" },
			footer: "10 purchases · €54.40 spent",
			hasOfferOnly: true,
		});
		expect(card.series.map((s) => s.storeName)).toEqual(["PINGO DOCE", "LIDL"]);
		expect(card.ticks.map((t) => t.label)).toEqual(["€4.50", "€5.25", "€6.00"]);
		expect(EXAMPLE_PRICES.months.map((m) => m.label)).toEqual([
			"Apr",
			"May",
			"Jun",
			"Jul",
			"Aug",
			"Sept",
		]);
	});
});
