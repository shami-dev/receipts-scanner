import { describe, expect, it } from "vitest";
import {
	hasOwnBar,
	isTaskScreen,
	pageChangeTarget,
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

describe("hasOwnBar", () => {
	it("is the two receipt editors, not the upload page", () => {
		expect(hasOwnBar("/to-review/receipt", "?token=abc")).toBe(true);
		expect(hasOwnBar("/receipts/r1", "?edit")).toBe(true);
		expect(hasOwnBar("/receipts/r1", "")).toBe(false);
		expect(hasOwnBar("/upload", "")).toBe(false);
		expect(hasOwnBar("/to-review", "")).toBe(false);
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

describe("pageChangeTarget", () => {
	const loading = (pathname: string, formMethod?: string) => ({
		state: "loading" as const,
		location: { pathname },
		formMethod,
	});

	it("is the destination of a move to another page", () => {
		expect(pageChangeTarget(loading("/prices"), "/dashboard")).toBe("/prices");
		expect(pageChangeTarget(loading("/receipts/r2"), "/receipts/r1")).toBe(
			"/receipts/r2",
		);
		// A GET form that lands on another page is a move too.
		expect(pageChangeTarget(loading("/receipts", "GET"), "/dashboard")).toBe(
			"/receipts",
		);
	});

	it("is nothing while idle", () => {
		expect(pageChangeTarget({ state: "idle" }, "/dashboard")).toBeNull();
	});

	it("is nothing for a reload of the same page", () => {
		// A new period, a search, or Load more: the page shows its own state.
		expect(pageChangeTarget(loading("/dashboard"), "/dashboard")).toBeNull();
		expect(
			pageChangeTarget(loading("/receipts", "GET"), "/receipts"),
		).toBeNull();
	});

	it("is nothing for a form submission, through its redirect", () => {
		expect(
			pageChangeTarget(
				{
					state: "submitting",
					location: { pathname: "/upload" },
					formMethod: "POST",
				},
				"/upload",
			),
		).toBeNull();
		// The scan's redirect to the review: the Upload button is still busy.
		expect(
			pageChangeTarget(loading("/to-review/receipt", "POST"), "/upload"),
		).toBeNull();
	});
});
