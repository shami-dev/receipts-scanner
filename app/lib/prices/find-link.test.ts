import { describe, expect, it } from "vitest";
import {
	findSearch,
	isFinding,
	loadedPage,
	onlyFindChanges,
	readFind,
} from "./find-link";
import { type PriceSheet, readSheet, sheetId } from "./sheets";

const params = (query: string) => new URLSearchParams(query);
const url = (path: string) => new URL(path, "http://localhost");

describe("the search in the address", () => {
	it("is open as soon as there is a q, empty or not", () => {
		expect(readFind(params(""))).toBeNull();
		expect(readFind(params("q="))).toEqual({ text: "", item: null });
		expect(readFind(params("q=coco&item=coconut-oil"))).toEqual({
			text: "coco",
			item: "coconut-oil",
		});
	});

	it("leaves the rest of the address as it is", () => {
		const open = findSearch(params("period=2026-11"), {
			text: "egg whites",
			item: null,
		});
		expect(open).toBe("?period=2026-11&q=egg+whites");
		expect(findSearch(params(open), null)).toBe("?period=2026-11");
		expect(findSearch(params("q=x&item=y"), null)).toBe("");
	});

	it("is only there on the pages that have it", () => {
		expect(isFinding("/prices", "?q=")).toBe(true);
		expect(isFinding("/receipts/r1", "?q=milk")).toBe(true);
		expect(isFinding("/receipts", "?period=2026")).toBe(false);
		expect(isFinding("/dashboard", "?q=milk")).toBe(false);
	});

	it("asks the server for nothing", () => {
		const isOnlyFind = (from: string, to: string, formMethod?: string) =>
			onlyFindChanges({ currentUrl: url(from), nextUrl: url(to), formMethod });
		expect(isOnlyFind("/prices", "/prices?q=")).toBe(true);
		expect(isOnlyFind("/receipts/r1?q=a", "/receipts/r1?q=ab&item=c")).toBe(
			true,
		);
		expect(isOnlyFind("/receipts?q=a", "/receipts/r1")).toBe(false);
		expect(isOnlyFind("/receipts?q=a", "/receipts?chain=Lidl")).toBe(false);
		// The same address again is a reload, and a form is a save.
		expect(isOnlyFind("/prices?q=a", "/prices?q=a")).toBe(false);
		expect(isOnlyFind("/receipts/r1", "/receipts/r1?q=", "POST")).toBe(false);
		expect(loadedPage(url("/receipts?q=a&more=1"))).toBe("/receipts?more=1");
	});
});

describe("the sheets in the address", () => {
	it("are read as they were written, whatever the store is called", () => {
		const sheets: PriceSheet[] = [
			{ kind: "thing", key: "tomatoes.plum" },
			{ kind: "thing", key: "butter", store: "A/C & Söhne 100%" },
			{ kind: "bought", key: "coconut-milk", pack: "400ml" },
			{ kind: "group", group: "dairy" },
			{ kind: "store", store: "Pão / Cia" },
			{ kind: "even" },
			{ kind: "rules" },
		];
		for (const sheet of sheets) {
			expect(readSheet(sheetId(sheet))).toEqual(sheet);
		}
	});

	it("are nothing for another page's, or a broken one", () => {
		for (const id of [null, "", "period", "thing", "store/%E0%A4%A"]) {
			expect(readSheet(id)).toBeNull();
		}
	});
});
