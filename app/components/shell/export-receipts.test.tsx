import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { item, receipt } from "~/lib/export/fixtures";
import type { ExportData } from "~/lib/export/types";
import { ExportForm } from "./export-receipts";

const words = (data: ExportData | null) =>
	renderToStaticMarkup(<ExportForm data={data} />)
		.replace(/<option.*?<\/option>/g, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ");

const DATA: ExportData = {
	thisMonth: "2027-01",
	receipts: [
		receipt("2026-11-19", [item("Salt", 100)]),
		receipt("2026-12-28", [item("Salt", 100)]),
	],
	copies: [],
	waiting: 0,
};

describe("ExportForm", () => {
	it("starts with every month, as CSV", () => {
		const html = renderToStaticMarkup(<ExportForm data={DATA} />);
		const chosen = [
			...html.matchAll(/<button[^>]*aria-pressed="true".*?<\/button>/g),
		].map(([button]) => button.replace(/<[^>]+>/g, " ").trim());
		expect(chosen).toEqual(["All", expect.stringMatching(/^CSV/)]);
		expect(words(DATA)).toContain("Export 2 receipts");
	});

	it("says what stays out, and how much of it", () => {
		expect(words(DATA)).toContain("Photos and your name stay out.");
		expect(words({ ...DATA, waiting: 1, copies: ["2026-12"] })).toContain(
			"Photos, your name, 1 receipt in To review and 1 copy of a receipt stay out.",
		);
	});

	it("can't export before the receipts are there", () => {
		expect(renderToStaticMarkup(<ExportForm data={null} />)).toMatch(
			/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Loading your receipts…/,
		);
	});
});
