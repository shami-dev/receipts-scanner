import { describe, expect, it } from "vitest";
import { LATER_FALLBACK, laterDestination } from "./later-destination";

describe("laterDestination", () => {
	it("keeps a path on this site, with its query and hash", () => {
		expect(laterDestination("/prices")).toBe("/prices");
		expect(laterDestination("/receipts?q=milk&pages=2#top")).toBe(
			"/receipts?q=milk&pages=2#top",
		);
	});

	it("refuses anything that would leave the site", () => {
		for (const to of [
			"//evil.example",
			"/\\evil.example",
			"/\t/evil.example",
			"/\n/evil.example",
			"https://evil.example/",
			"javascript:alert(1)",
		]) {
			expect(laterDestination(to)).toBe(LATER_FALLBACK);
		}
	});

	it("falls back when there is nothing usable", () => {
		expect(laterDestination("")).toBe(LATER_FALLBACK);
		expect(laterDestination("prices")).toBe(LATER_FALLBACK);
		expect(laterDestination(null)).toBe(LATER_FALLBACK);
	});
});
