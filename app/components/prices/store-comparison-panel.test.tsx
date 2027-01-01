import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreComparisons } from "~/lib/store-comparison";
import { StoreComparisonPanel } from "./store-comparison-panel";

const { demo } = vi.hoisted(() => ({ demo: { on: false } }));
vi.mock("~/hooks/use-is-demo", () => ({ useIsDemo: () => demo.on }));

const group = (count: number): StoreComparisons => ({
	comparisons: Array.from({ length: count }, (_, i) => ({
		key: `${i}`,
		title: `Product ${i + 1}`,
		headline: "Cheapest at LIDL",
		lead: "15% less than ALDI",
		notes: [],
		priceText: "€6.30",
		unitLabel: "per l",
		stores: [],
		leftOut: [],
	})),
	missingSizes: [
		{
			key: "kefir",
			title: "Kefir",
			note: "No size at LIDL",
			receiptId: "receipt-1",
		},
	],
	missingSizesText: "1 more product can't be compared",
});

function render(count: number): string {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => <StoreComparisonPanel group={group(count)} />,
		},
	]);
	return renderToStaticMarkup(<Stub />);
}

beforeEach(() => {
	demo.on = false;
});

describe("StoreComparisonPanel", () => {
	it("shows five products, and offers the rest", () => {
		const html = render(6);
		expect(html).toContain("Product 5");
		expect(html).not.toContain("Product 6");
		expect(html).toContain("Show all 6 products");
		expect(render(5)).not.toContain("Show all");
	});

	it("reads as one sentence, with the commas a phone hides", () => {
		const text = render(1).replace(/<[^>]*>/g, "");
		expect(text).toContain("Cheapest at LIDL, 15% less than ALDI");
	});

	it("links a missing size to its receipt's edit form, but not in the demo", () => {
		expect(render(0)).toContain('href="/receipts/receipt-1?edit=1"');
		expect(render(0)).toContain("row-link-host");
		expect(render(0)).toMatch(/<a [^>]*class="(?:[^"]* )?row-link[ "]/);
		demo.on = true;
		const html = render(0);
		expect(html).toContain("No size at LIDL");
		expect(html).not.toContain("Add size");
		expect(html).not.toContain("row-link");
	});
});
