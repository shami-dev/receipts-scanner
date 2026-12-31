import { renderToReadableStream } from "react-dom/server.edge";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import type { PricePanel } from "~/lib/price-history-cards";
import { StreamedPriceHistoryPanel } from "./price-history-panel";

const PANEL: PricePanel = {
	rows: [
		{
			productId: "coffee",
			title: "Ground coffee",
			unitText: null,
			printedName: null,
			storeName: null,
			first: { priceText: "€3.99", monthText: "May" },
			latestText: "€4.89",
			kind: "price",
			change: { direction: "up", text: "23%" },
			sentence: "Up 23% at LARKMOOR MARKET since May, from €3.99.",
			points: [
				{ monthIndex: 0, yFraction: 0 },
				{ monthIndex: 7, yFraction: 1 },
			],
			joined: true,
		},
	],
	storeName: "LARKMOOR MARKET",
	firstMonthText: "May",
	monthCount: 8,
};

/** The page once the promise has settled, as the server streams it. */
async function render(panel: Promise<PricePanel | null>) {
	const Stub = createRoutesStub([
		{
			path: "/",
			Component: () => <StreamedPriceHistoryPanel panel={panel} loadKey="a" />,
		},
	]);
	const stream = await renderToReadableStream(<Stub />, {
		onError: () => undefined,
	});
	await stream.allReady;
	return new Response(stream).text();
}

describe("StreamedPriceHistoryPanel", () => {
	it("draws the rows, and says each change in full", async () => {
		const html = await render(Promise.resolve(PANEL));
		expect(html).toContain("at Larkmoor Market");
		expect(html).toContain("In May");
		expect(html).toContain(PANEL.rows[0].sentence);
	});

	it("draws nothing when no product qualifies", async () => {
		expect(await render(Promise.resolve(null))).not.toContain("Prices");
	});

	it("draws nothing when the query fails, rather than taking the page down", async () => {
		const failed = Promise.reject(new Error("timed out"));
		failed.catch(() => undefined);
		expect(await render(failed)).not.toContain("Prices");
	});
});
