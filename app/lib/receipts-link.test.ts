import { describe, expect, it } from "vitest";
import {
	isSameList,
	listHref,
	moreHref,
	openReceiptId,
	readListRequest,
	receiptHref,
	receiptsPeriodHref,
	searchHref,
} from "~/lib/receipts-link";

const params = (query: string) => new URLSearchParams(query);

describe("readListRequest", () => {
	it("reads what the list is asked for", () => {
		expect(
			readListRequest(params("period=2026-12&q=milk&chain=LIDL&more=2")),
		).toMatchObject({
			period: "2026-12",
			search: { words: ["milk"] },
			store: "LIDL",
			more: 2,
		});
	});

	it("takes anything it can't read as not asked for", () => {
		expect(
			readListRequest(params("period=2026-13&q=+-+&chain=+&more=-4")),
		).toEqual({ period: null, search: null, store: null, more: 0 });
		expect(readListRequest(params("more=abc")).more).toBe(0);
		expect(readListRequest(params("more=100000")).more).toBeLessThan(1000);
	});
});

describe("the addresses of a receipt and its list", () => {
	it("carry the list to the receipt, its editor and back", () => {
		const list = params("period=2026-12&q=milk&more=2");
		const query = "?period=2026-12&q=milk&more=2";
		expect(receiptHref("r1", list)).toBe(`/receipts/r1${query}`);
		expect(receiptHref("r1", list, { edit: true })).toBe(
			`/receipts/r1${query}&edit=1`,
		);
		expect(listHref(params(`${query}&edit`))).toBe(`/receipts${query}`);
	});

	it("carry nothing when nothing was asked for, or nothing it knows", () => {
		const list = params("range=last-month&q=");
		expect(receiptHref("r1", list)).toBe("/receipts/r1");
		expect(receiptHref("r1", list, { edit: true })).toBe("/receipts/r1?edit=1");
		expect(listHref(list)).toBe("/receipts");
	});

	it("go back to the receipt's own month when no list was named", () => {
		const month = { period: "2026-08" };
		expect(listHref(params("edit"), month)).toBe("/receipts?period=2026-08");
		expect(listHref(params("period=2026"), month)).toBe(
			"/receipts?period=2026",
		);
		expect(listHref(params("q=milk"), month)).toBe("/receipts?q=milk");
	});

	it("show one slip more on the same page", () => {
		expect(moreHref("/receipts", params("q=milk"))).toBe(
			"/receipts?q=milk&more=1",
		);
		expect(moreHref("/receipts/r1", params("more=1"))).toBe(
			"/receipts/r1?more=2",
		);
	});

	it("start a search afresh, and keep the period to go back to", () => {
		const list = params("period=2026-11&chain=LIDL&more=3");
		expect(searchHref(list, { q: "milk" })).toBe(
			"/receipts?period=2026-11&q=milk",
		);
		expect(searchHref(list)).toBe("/receipts?period=2026-11");
		expect(receiptsPeriodHref("2026")).toBe("/receipts?period=2026");
	});

	it("tell a receipt from the list and from Undo's own address", () => {
		expect(openReceiptId("/receipts/r1")).toBe("r1");
		expect(openReceiptId("/receipts")).toBeNull();
		expect(openReceiptId("/receipts/r1/x")).toBeNull();
	});

	it("tell whether two of them have the same list", () => {
		const url = (path: string) => new URL(path, "http://localhost");
		expect(
			isSameList(url("/receipts?q=milk"), url("/receipts/r1?edit&q=milk")),
		).toBe(true);
		expect(isSameList(url("/receipts"), url("/receipts?more=1"))).toBe(false);
	});
});
