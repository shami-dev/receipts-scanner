import { describe, expect, it } from "vitest";
import {
	isTaskScreen,
	pagePathname,
	RETURN_REFRESH_MS,
	shouldRefreshOnReturn,
} from "~/lib/app-shell";

describe("isTaskScreen", () => {
	it("is the upload page and the review screen", () => {
		expect(isTaskScreen("/upload", "")).toBe(true);
		expect(isTaskScreen("/to-review/receipt", "?token=abc")).toBe(true);
	});

	it("is a saved receipt only while its edit form is open", () => {
		expect(isTaskScreen("/receipts/r1", "?edit")).toBe(true);
		expect(isTaskScreen("/receipts/r1", "?from=x&edit=")).toBe(true);
		expect(isTaskScreen("/receipts/r1", "")).toBe(false);
	});

	it("is not a list or overview page", () => {
		for (const pathname of [
			"/dashboard",
			"/prices",
			"/receipts",
			"/to-review",
		]) {
			expect(isTaskScreen(pathname, "")).toBe(false);
		}
		// `?edit` means nothing on the receipts list itself.
		expect(isTaskScreen("/receipts", "?edit")).toBe(false);
	});
});

describe("shouldRefreshOnReturn", () => {
	const back = {
		visible: true,
		online: true,
		sinceLastLoadMs: RETURN_REFRESH_MS,
	};

	it("reloads once the last load is old enough", () => {
		expect(shouldRefreshOnReturn(back)).toBe(true);
		expect(
			shouldRefreshOnReturn({
				...back,
				sinceLastLoadMs: RETURN_REFRESH_MS - 1,
			}),
		).toBe(false);
	});

	it("never reloads while hidden or offline", () => {
		expect(shouldRefreshOnReturn({ ...back, visible: false })).toBe(false);
		expect(shouldRefreshOnReturn({ ...back, online: false })).toBe(false);
	});
});

describe("pagePathname", () => {
	it("is the path of a page load", () => {
		expect(pagePathname("http://x.test/to-review?a=1")).toBe("/to-review");
	});

	it("drops a client navigation's .data suffix", () => {
		expect(pagePathname("http://x.test/to-review.data?_routes=a")).toBe(
			"/to-review",
		);
		expect(pagePathname("http://x.test/_root.data")).toBe("/");
	});
});
