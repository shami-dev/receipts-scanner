import { describe, expect, it } from "vitest";
import {
	MAX_RECEIPT_PAGES,
	parsePagesParam,
	withParams,
} from "~/lib/receipts-link";

describe("parsePagesParam", () => {
	it("reads a valid count as-is", () => {
		expect(parsePagesParam("3")).toBe(3);
	});

	it("falls back to one page when missing, malformed or below one", () => {
		expect(parsePagesParam(null)).toBe(1);
		expect(parsePagesParam("")).toBe(1);
		expect(parsePagesParam("abc")).toBe(1);
		expect(parsePagesParam("0")).toBe(1);
		expect(parsePagesParam("-2")).toBe(1);
	});

	it("caps a hand-edited count at the ceiling", () => {
		expect(parsePagesParam("100000")).toBe(MAX_RECEIPT_PAGES);
	});
});

describe("withParams", () => {
	const params = (query: string) => new URLSearchParams(query);

	it("sets and drops params, leaving the rest alone", () => {
		expect(
			withParams(params("range=3months&chain=LIDL&store=li"), {
				chain: null,
				productType: "pt-1",
			}).toString(),
		).toBe("range=3months&store=li&productType=pt-1");
	});

	it("resets to page one on any change other than pages", () => {
		expect(
			withParams(params("range=3months&store=li&pages=3"), {
				store: "lid",
			}).toString(),
		).toBe("range=3months&store=lid");
		expect(
			withParams(params("chain=LIDL&pages=3"), { chain: null }).toString(),
		).toBe("");
	});

	it("keeps every filter when only pages changes", () => {
		expect(
			withParams(params("range=custom&from=2026-08-01&to=2026-08-31&pages=2"), {
				pages: "3",
			}).toString(),
		).toBe("range=custom&from=2026-08-01&to=2026-08-31&pages=3");
	});

	it("drops the custom dates when range moves to a preset", () => {
		expect(
			withParams(params("range=custom&from=2026-08-01&to=2026-08-31"), {
				range: "this-month",
			}).toString(),
		).toBe("range=this-month");
	});

	it("keeps the dates a custom range patch sets", () => {
		expect(
			withParams(params("range=3months&pages=2"), {
				range: "custom",
				from: "2026-08-01",
				to: "2026-08-31",
			}).toString(),
		).toBe("range=custom&from=2026-08-01&to=2026-08-31");
	});

	it("does not mutate the params it was given", () => {
		const before = params("chain=LIDL&pages=2");
		withParams(before, { chain: null });
		expect(before.toString()).toBe("chain=LIDL&pages=2");
	});
});
